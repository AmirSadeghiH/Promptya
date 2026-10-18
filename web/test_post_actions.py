"""The post page's two reader actions: share / copy link, and "Use with AI".

Every post ships both, and both are server-rendered as real controls and real
links — a reader with JavaScript off must still reach every destination from
the HTML alone. These tests pin the rendered markup: the two triggers, the
share targets, the six AI services with the prompt carried in the URL where
the service documents one, the copy-first fallback where it does not, and the
Android packages whose app links are verified.

The browser half (opening the disclosure, the clipboard write, the ``intent:``
hand-off) is JS behaviour and is verified in the preview, not here.

The fixtures and the ``secure=True`` discipline mirror ``web/test_seo.py``:
``CanonicalHostMiddleware`` 301s any plain-http request onto ``SITE_URL``, so a
test that forgets it asserts against a redirect body and reports a failure
that looks like a template bug.

``urlencode`` here is ``urllib.parse.quote`` — the exact function Django's
``|urlencode`` filter runs on a string (default ``safe="/"``), so the
expectations match the rendering character for character.
"""

import re
from urllib.parse import quote as urlencode

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from posts.models import Category, Post

#: The test client's own host, so absolute URLs are assertable.
ORIGIN = "https://testserver"

#: The "Use with AI" menu, as rendered: (label, href).
AI_SERVICES = (
    ("ChatGPT", "https://chatgpt.com/?q="),
    ("Claude", "https://claude.ai/new?q="),
    ("Gemini", "https://gemini.google.com/app"),
    ("DeepSeek", "https://chat.deepseek.com/"),
    ("Grok", "https://grok.com/?q="),
    ("Perplexity", "https://www.perplexity.ai/search?q="),
)

#: Services with no documented prefill URL: they must open copy-first instead.
COPY_FIRST = {"https://gemini.google.com/app", "https://chat.deepseek.com/"}

#: The Android package naming each service's *verified* app link, so an
#: installed app opens directly from the ``intent:`` URL app.js builds.
ANDROID_PACKAGES = (
    "com.openai.chatgpt",
    "com.anthropic.claude",
    "ai.x.grok",
    "ai.perplexity.app.android",
)


@override_settings(SITE_URL=ORIGIN, ALLOWED_HOSTS=["testserver"])
class PostActionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.author = get_user_model().objects.create_user(
            username="writer", email="writer@example.com", password="test-password"
        )
        cls.category = Category.objects.create(name="Writing", slug="writing")
        cls.prompt = "A sonnet: light & fog at dawn?"
        cls.title = "A dawn-lit lighthouse"
        cls.post = Post.objects.create(
            author=cls.author,
            category=cls.category,
            post_type=Post.PostType.PROMPT,
            title=cls.title,
            prompt=cls.prompt,
        )
        cls.path = f"/en/post/{cls.post.slug}/"

    def page(self, path=None):
        """GET *path* (default: the post page) and return the body."""
        response = self.client.get(path or self.path, secure=True)
        self.assertEqual(response.status_code, 200, path or self.path)
        return response.content.decode()

    # -- the two buttons ---------------------------------------------------

    def test_the_post_page_renders_exactly_two_action_buttons(self):
        html = self.page()
        self.assertEqual(html.count('<details class="post-action-menu"'), 2)
        self.assertEqual(html.count('class="stat-btn action-trigger"'), 2)
        self.assertIn('data-i18n="share">Share<', html)
        self.assertIn('data-i18n="use_with_ai">Use with AI<', html)
        # Both disclosures start closed; the summary is what opens them.
        self.assertNotIn("<details class=\"post-action-menu\" open", html)

    def test_the_farsi_page_translates_both_buttons(self):
        html = self.page(f"/fa/post/{self.post.slug}/")
        self.assertIn('data-i18n="share">اشتراک<', html)
        self.assertIn('data-i18n="use_with_ai">استفاده با هوش مصنوعی<', html)

    # -- the share menu ----------------------------------------------------

    def test_the_share_menu_carries_the_canonical_url(self):
        html = self.page()
        canonical = f"{ORIGIN}/en/post/{self.post.slug}/"
        encoded = urlencode(canonical)
        self.assertIn(f'data-share-url="{canonical}"', html)
        self.assertIn("data-share-copy", html)
        self.assertIn(f"https://wa.me/?text={encoded}", html)
        self.assertIn(f"https://twitter.com/intent/tweet?url={encoded}", html)
        self.assertIn(f"https://t.me/share/url?url={encoded}", html)
        self.assertIn(f"mailto:?subject={urlencode(self.title)}&amp;body={encoded}", html)
        # Rendered hidden: JS unhides it only where navigator.share exists.
        self.assertRegex(html, r'data-share-native[^>]* hidden')

    def test_the_share_menu_labels_are_translated(self):
        html = self.page()
        self.assertIn('data-i18n="copy_link">Copy link<', html)
        self.assertIn('data-i18n="use_with_ai"', html)
        fa = self.page(f"/fa/post/{self.post.slug}/")
        self.assertIn('data-i18n="copy_link">کپی پیوند<', fa)

    # -- the "Use with AI" menu -------------------------------------------

    def test_every_ai_service_is_offered_with_the_prompt(self):
        html = self.page()
        encoded_prompt = urlencode(self.prompt)
        for label, href in AI_SERVICES:
            with self.subTest(service=label):
                self.assertIn(f"<span>{label}</span>", html)
                if href.endswith("q="):
                    # Prefill services carry the prompt in the URL itself.
                    self.assertIn(f"{href}{encoded_prompt}", html)
                else:
                    self.assertIn(f'href="{href}"', html)

    def test_services_without_a_prefill_url_carry_data_ai_copy(self):
        html = self.page()
        found = set(
            re.findall(
                r'<a class="action-menu-item"[^>]*data-ai-copy[^>]*?href="([^"]+)"',
                html,
            )
        )
        self.assertEqual(found, COPY_FIRST)

    def test_the_verified_android_app_links_name_their_package(self):
        html = self.page()
        for package in ANDROID_PACKAGES:
            with self.subTest(package=package):
                self.assertIn(f'data-android-package="{package}"', html)
        self.assertEqual(html.count("data-android-package="), len(ANDROID_PACKAGES))

    def test_a_post_without_a_prompt_falls_back_to_its_title(self):
        bare = Post.objects.create(
            author=self.author,
            category=self.category,
            post_type=Post.PostType.PROMPT,
            title="No prompt saved",
            prompt="",
        )
        html = self.page(f"/en/post/{bare.slug}/")
        self.assertIn(f"https://chatgpt.com/?q={urlencode('No prompt saved')}", html)
        # The copy-first services need no prompt in the URL at all.
        self.assertIn('href="https://chat.deepseek.com/"', html)
