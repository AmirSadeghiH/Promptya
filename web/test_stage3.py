import json

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from imagegen.presets import model_family, presets_for_model
from interactions.models import Like
from posts.models import Category, Post, Tag


class PresetTests(TestCase):
    def test_family_detection_and_presets(self):
        self.assertEqual(model_family("gapgpt/z-image"), "zimage")
        self.assertEqual(model_family("unknown-model-x"), "default")
        presets = presets_for_model("gapgpt/z-image", lang="en")
        self.assertGreaterEqual(len(presets), 3)
        self.assertTrue(all(p["sample"] and p["suffix"] for p in presets))
        fa = presets_for_model("gapgpt/z-image", lang="fa")
        self.assertNotEqual(presets[0]["label"], fa[0]["label"])


class OgCardTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="carder", email="carder@example.com", password="pw-test-123"
        )
        self.category = Category.objects.create(name="CardCat", slug="cardcat")
        self.post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="A quiet lighthouse at dawn",
            prompt="A quiet lighthouse at dawn, soft mist, warm light",
        )

    def test_card_endpoint_returns_png(self):
        response = self.client.get(reverse("web:post-card", args=[self.post.slug]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertTrue(response.content.startswith(b"\x89PNG"))

    def test_text_post_detail_uses_card_as_og_image_with_dims(self):
        response = self.client.get(reverse("web:post-detail", args=[self.post.slug]))
        self.assertEqual(response.status_code, 200)
        html = response.content.decode()
        self.assertIn(f"/post/{self.post.slug}/card.png", html)
        self.assertIn('property="og:image:width" content="1200"', html)
        self.assertIn('property="og:image:height" content="630"', html)


class LanguageTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="languser", email="languser@example.com", password="pw-test-123"
        )
        self.category = Category.objects.create(name="LangCat", slug="langcat")
        self.fa_post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="پرامپت فارسی",
            prompt="یک پرامپت فارسی برای تست",
            language="fa",
        )
        self.en_post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="English prompt test",
            prompt="An English prompt for testing",
            language="en",
        )

    def test_create_api_stores_language_and_serializes_it(self):
        self.client.force_login(self.user)
        response = self.client.post(
            reverse("posts:post-create"),
            json.dumps(
                {
                    "post_type": "prompt",
                    "title": "New Persian prompt",
                    "description": "desc",
                    "prompt": "متن پرامپت",
                    "ai_model": "GPT-5",
                    "language": "fa",
                    "category_id": self.category.id,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["post"]["language"], "fa")

    def test_create_api_rejects_unknown_language(self):
        self.client.force_login(self.user)
        response = self.client.post(
            reverse("posts:post-create"),
            json.dumps(
                {
                    "post_type": "prompt",
                    "title": "Bad language",
                    "description": "desc",
                    "prompt": "prompt",
                    "ai_model": "GPT-5",
                    "language": "xx",
                    "category_id": self.category.id,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("language", response.json()["errors"])

    def test_search_html_filters_by_language(self):
        response = self.client.get(reverse("web:search"), {"q": "پرامپت", "lang": "fa"})
        self.assertEqual(response.status_code, 200)
        html = response.content.decode()
        self.assertIn("پرامپت فارسی", html)

    def test_search_api_filters_by_language(self):
        response = self.client.get(reverse("posts:search"), {"q": "English", "lang": "en"})
        self.assertEqual(response.status_code, 200)
        titles = [row["title"] for row in response.json()["results"]]
        self.assertIn("English prompt test", titles)
        self.assertNotIn("پرامپت فارسی", titles)
        detail = self.client.get(reverse("posts:post-detail", args=[self.fa_post.pk]))
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["post"]["language"], "fa")


class SuggestTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="suggester", email="suggester@example.com", password="pw-test-123"
        )
        self.category = Category.objects.create(name="Sunset art", slug="sunset-art")
        tag = Tag.objects.create(name="sunset", slug="sunset")
        self.post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="Sunset over water",
            prompt="A warm sunset over calm water",
        )
        self.post.tags.add(tag)

    def test_short_query_returns_empty(self):
        response = self.client.get(reverse("posts:post-suggest"), {"q": "s"})
        data = response.json()
        self.assertEqual(data["posts"], [])
        self.assertEqual(data["categories"], [])

    def test_query_returns_grouped_results(self):
        response = self.client.get(reverse("posts:post-suggest"), {"q": "sunset"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(any(p["title"] == "Sunset over water" for p in data["posts"]))
        self.assertTrue(any(c["slug"] == "sunset-art" for c in data["categories"]))
        self.assertTrue(any(t["slug"] == "sunset" for t in data["tags"]))
        self.assertEqual(
            data["posts"][0]["url"], f"/post/{self.post.slug}/"
        )


class OnboardingAndEmptyStateTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="newbie", email="newbie@example.com", password="pw-test-123"
        )

    def test_home_shows_onboarding_only_for_anonymous(self):
        anon = self.client.get(reverse("web:home"))
        self.assertContains(anon, "data-onboarding")
        self.client.force_login(self.user)
        authed = self.client.get(reverse("web:home"))
        self.assertNotContains(authed, "data-onboarding")

    def test_saved_empty_state_has_cta(self):
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:saved"))
        self.assertContains(response, "empty-state")
        self.assertContains(response, reverse("web:explore"))


class AnalyticsTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="analyst", email="analyst@example.com", password="pw-test-123"
        )
        self.other = get_user_model().objects.create_user(
            username="otheruser", email="other@example.com", password="pw-test-123"
        )
        self.category = Category.objects.create(name="AnalyticsCat", slug="analyticscat")
        self.post = Post.objects.create(
            author=self.user,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="My measured prompt",
            prompt="prompt for analytics",
        )
        self.other_post = Post.objects.create(
            author=self.other,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="Not my prompt",
            prompt="someone else",
        )

    def test_anonymous_is_redirected_to_login(self):
        response = self.client.get(reverse("web:analytics"))
        self.assertEqual(response.status_code, 302)

    def test_owner_sees_counts_and_noindex(self):
        Like.objects.create(user=self.other, post=self.post)
        self.client.force_login(self.user)
        response = self.client.get(reverse("web:analytics"))
        self.assertEqual(response.status_code, 200)
        html = response.content.decode()
        self.assertIn("My measured prompt", html)
        self.assertNotIn("Not my prompt", html)
        self.assertIn('name="robots" content="noindex, nofollow"', html)
        row = response.context["rows"][0]
        self.assertEqual(row.likes_total, 1)
        self.assertEqual(response.context["totals"]["likes"], 1)
