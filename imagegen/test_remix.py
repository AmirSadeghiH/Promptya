import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from credits.services import SIGNUP_CREDITS
from imagegen.models import AIConfig, GeneratedImage
from imagegen.services import recent_generations, serialize_generation
from imagegen.tests import MediaTestCase, _factory
from posts.models import Category, Post


class RemixChainTests(MediaTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="remixer", email="remixer@example.com", password="pw-test-123"
        )
        self.other = get_user_model().objects.create_user(
            username="stranger", email="stranger@example.com", password="pw-test-123"
        )
        self.config = AIConfig.objects.create(api_key="sk-test", model="gapgpt/z-image")
        self.category, _ = Category.objects.get_or_create(name="Art", slug="art")
        self.post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.IMAGE,
            title="Sea",
            prompt="A stormy sea at dusk",
        )

    def _generate(self, **extra):
        payload = {"prompt": "A stormy sea at dusk"}
        payload.update(extra)
        return self.client.post(
            reverse("imagegen:generate"),
            data=json.dumps(payload),
            content_type="application/json",
        )

    def test_remix_links_to_parent_and_carries_its_source_post(self):
        self.client.force_login(self.user)
        with patch("imagegen.services.ImageProvider", _factory()):
            first = self._generate(source_post_id=self.post.pk)
            self.assertEqual(first.status_code, 201)
            parent_id = first.json()["generation"]["id"]
            second = self._generate(remix_of=parent_id)

        self.assertEqual(second.status_code, 201)
        generation = second.json()["generation"]
        self.assertEqual(generation["remixed_from"], parent_id)
        self.assertEqual(generation["source_post_id"], self.post.pk)
        chain = generation["remix_chain"]
        self.assertEqual([row["id"] for row in chain], [parent_id])

        record = GeneratedImage.objects.get(pk=generation["id"])
        self.assertEqual(record.remixed_from_id, parent_id)
        self.assertEqual(get_balance_after(self.user), SIGNUP_CREDITS - 160)

    def test_a_remix_only_accepts_the_users_own_ready_generation(self):
        parent = GeneratedImage.objects.create(
            user=self.other, prompt="Foreign", status=GeneratedImage.Status.READY
        )
        self.client.force_login(self.user)
        with patch("imagegen.services.ImageProvider", _factory()):
            response = self._generate(remix_of=parent.pk)

        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.json()["generation"]["remixed_from"])
        self.assertEqual(response.json()["generation"]["remix_chain"], [])

    def test_recent_generations_serializes_the_chain(self):
        root = GeneratedImage.objects.create(
            user=self.user, prompt="Root", status=GeneratedImage.Status.READY
        )
        child = GeneratedImage.objects.create(
            user=self.user,
            prompt="Child",
            status=GeneratedImage.Status.READY,
            remixed_from=root,
        )
        grandchild = GeneratedImage.objects.create(
            user=self.user,
            prompt="Grandchild",
            status=GeneratedImage.Status.READY,
            remixed_from=child,
        )
        chain = serialize_generation(grandchild)["remix_chain"]
        self.assertEqual([row["id"] for row in chain], [child.pk, root.pk])
        self.assertEqual(recent_generations(self.user)[0]["remixed_from"], child.pk)

    def test_studio_prefill_reads_a_remix_parameter(self):
        parent = GeneratedImage.objects.create(
            user=self.user,
            prompt="A forest in the rain",
            status=GeneratedImage.Status.READY,
            source_post=self.post,
        )
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:studio"), {"remix": parent.pk})
        prefill = response.context["prefill"]
        self.assertEqual(prefill["prompt"], "A forest in the rain")
        self.assertEqual(prefill["remix_id"], parent.pk)
        self.assertEqual(prefill["source_post_id"], self.post.pk)
        self.assertContains(response, f"remixId: {parent.pk}")

    def test_studio_prefill_ignores_another_users_remix(self):
        parent = GeneratedImage.objects.create(
            user=self.other, prompt="Not yours", status=GeneratedImage.Status.READY
        )
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:studio"), {"remix": parent.pk})
        self.assertIsNone(response.context["prefill"]["remix_id"])
        self.assertEqual(response.context["prefill"]["prompt"], "")


def get_balance_after(user):
    from credits.services import get_balance

    return get_balance(user)
