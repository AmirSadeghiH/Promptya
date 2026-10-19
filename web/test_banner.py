"""The admin-managed announcement banner.

The banner is a singleton (`core.SiteBanner`). These tests pin the three states
that matter to a reader — off, on, and on-but-untitled — plus the language
fallback: a Persian reader sees the Persian copy when an editor wrote one, and
the English copy (never a blank strip) when they did not.

The model's `save()` forces pk=1 so no shell session or fixture can create a
second banner that nothing would ever render; that invariant is pinned too.
"""

from django.test import TestCase

from core.models import SiteBanner


class SiteBannerRenderingTests(TestCase):
    def banner(self, **overrides):
        values = {
            "enabled": True,
            "message": "Promptya 2.0 is live",
            "message_fa": "پرامپتیا ۲٫۰ منتشر شد",
            "action_label": "See what's new",
            "action_label_fa": "تازه‌ها را ببینید",
            "action_url": "/en/explore/",
        }
        values.update(overrides)
        return SiteBanner.objects.create(**values)

    def html(self, url="/en/"):
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        return response.content.decode()

    def test_disabled_banner_renders_nothing(self):
        self.banner(enabled=False)
        html = self.html()
        self.assertNotIn("site-banner", html)
        self.assertNotIn("Promptya 2.0 is live", html)

    def test_enabled_banner_renders_above_the_header(self):
        self.banner()
        html = self.html()
        self.assertIn("site-banner", html)
        self.assertIn("Promptya 2.0 is live", html)
        self.assertIn('href="/en/explore/"', html)
        self.assertIn("See what&#x27;s new", html)
        # It is the first chrome on the page: before the sticky topbar.
        self.assertLess(html.index("site-banner"), html.index('class="topbar"'))

    def test_farsi_readers_get_the_persian_copy(self):
        self.banner()
        html = self.html("/fa/")
        self.assertIn("پرامپتیا ۲٫۰ منتشر شد", html)
        self.assertIn("تازه‌ها را ببینید", html)
        self.assertNotIn("Promptya 2.0 is live", html)

    def test_empty_persian_copy_falls_back_to_english(self):
        self.banner(message_fa="", action_label_fa="")
        html = self.html("/fa/")
        self.assertIn("Promptya 2.0 is live", html)
        self.assertIn("See what&#x27;s new", html)

    def test_enabled_but_empty_message_renders_nothing(self):
        self.banner(message="", message_fa="")
        self.assertNotIn("site-banner", self.html())

    def test_dismissal_key_changes_when_the_copy_changes(self):
        banner = self.banner()
        first = banner.storage_key
        banner.message = "A different announcement"
        banner.save()
        banner.refresh_from_db()
        self.assertNotEqual(first, banner.storage_key)

    def test_only_one_row_can_exist(self):
        first = self.banner()
        second = self.banner(message="Second")
        self.assertEqual(first.pk, 1)
        self.assertEqual(second.pk, 1)
        self.assertEqual(SiteBanner.objects.count(), 1)
        self.assertEqual(SiteBanner.load().message, "Second")
