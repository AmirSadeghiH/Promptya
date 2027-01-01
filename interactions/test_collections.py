import json

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from interactions.models import Collection, CollectionItem
from posts.models import Category, Post


def _post(author, title="A prompt"):
    category, _ = Category.objects.get_or_create(name="Writing", slug="writing")
    return Post.objects.create(
        author=author,
        category=category,
        post_type=Post.PostType.PROMPT,
        title=title,
        prompt="Write a short story about the sea.",
    )


class CollectionApiTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="collector", email="collector@example.com", password="pw-test-123"
        )
        self.other = get_user_model().objects.create_user(
            username="intruder", email="intruder@example.com", password="pw-test-123"
        )
        self.post = _post(self.other)
        self.client.force_login(self.user)

    def test_anonymous_is_401(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/collections/").status_code, 401)

    def test_create_and_list(self):
        response = self.client.post(
            "/api/collections/",
            data=json.dumps({"name": "Cinematic portraits", "is_public": False}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        body = response.json()["collection"]
        self.assertEqual(body["name"], "Cinematic portraits")
        self.assertFalse(body["is_public"])
        self.assertTrue(body["slug"])

        listing = self.client.get("/api/collections/").json()["results"]
        self.assertEqual([c["name"] for c in listing], ["Cinematic portraits"])

    def test_duplicate_names_get_distinct_slugs(self):
        for _ in range(2):
            self.client.post(
                "/api/collections/",
                data=json.dumps({"name": "Same"}),
                content_type="application/json",
            )
        slugs = list(Collection.objects.filter(user=self.user).values_list("slug", flat=True))
        self.assertEqual(len(set(slugs)), 2)

    def test_empty_name_is_rejected(self):
        response = self.client.post(
            "/api/collections/",
            data=json.dumps({"name": "   "}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_add_and_remove_post(self):
        collection = Collection.objects.create(user=self.user, name="Picks")
        url = f"/api/collections/{collection.pk}/posts/{self.post.pk}/"

        added = self.client.post(url)
        self.assertEqual(added.status_code, 200)
        self.assertTrue(added.json()["in_collection"])
        self.assertEqual(added.json()["post_count"], 1)
        self.assertTrue(CollectionItem.objects.filter(collection=collection, post=self.post).exists())

        removed = self.client.delete(url)
        self.assertEqual(removed.status_code, 200)
        self.assertFalse(removed.json()["in_collection"])
        self.assertFalse(CollectionItem.objects.filter(collection=collection, post=self.post).exists())

    def test_cannot_touch_another_users_collection(self):
        collection = Collection.objects.create(user=self.other, name="Theirs")
        url = f"/api/collections/{collection.pk}/posts/{self.post.pk}/"
        self.assertEqual(self.client.post(url).status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(
            self.client.delete(f"/api/collections/{collection.pk}/delete/").status_code, 404
        )
        self.assertTrue(Collection.objects.filter(pk=collection.pk).exists())


class CollectionPageTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="reader", email="reader@example.com", password="pw-test-123"
        )
        self.other = get_user_model().objects.create_user(
            username="author", email="author@example.com", password="pw-test-123"
        )
        self.post = _post(self.other)

    def test_collections_page_requires_login(self):
        response = self.client.get(reverse("web:collections"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login/", response["Location"])

    def test_collections_page_lists_own_collections(self):
        Collection.objects.create(user=self.user, name="My picks")
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:collections"))
        self.assertContains(response, "My picks")
        self.assertContains(response, 'id="collection-create-form"')

    def test_public_collection_page_lists_its_posts(self):
        collection = Collection.objects.create(user=self.other, name="Public picks", is_public=True)
        CollectionItem.objects.create(collection=collection, post=self.post)
        url = reverse("web:collection-detail", args=[self.other.username, collection.slug])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Public picks")
        self.assertContains(response, self.post.title)

    def test_private_collection_is_hidden_from_other_visitors(self):
        collection = Collection.objects.create(user=self.other, name="Secret", is_public=False)
        url = reverse("web:collection-detail", args=[self.other.username, collection.slug])
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_post_detail_shows_add_to_collection_for_signed_in_users(self):
        Collection.objects.create(user=self.user, name="My picks")
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:post-detail", args=[self.post.slug]))
        self.assertContains(response, "data-collection-add")
        self.assertContains(response, "My picks")
