from django.test import TestCase
from django.urls import reverse

from web import views


class ServiceWorkerScopeTests(TestCase):
    """The worker must be served from the site root to control the whole origin."""

    def test_worker_is_served_from_the_root_with_full_scope(self):
        response = self.client.get("/sw.js")
        self.assertEqual(response.status_code, 200)
        self.assertIn("javascript", response["Content-Type"])
        self.assertEqual(response["Service-Worker-Allowed"], "/")
        self.assertIn("no-cache", response["Cache-Control"])
        self.assertContains(response, "promptya-v11-console")

    def test_worker_is_not_behind_a_language_prefix(self):
        self.assertEqual(reverse("service-worker"), "/sw.js")
        self.assertEqual(self.client.get("/en/sw.js").status_code, 404)
        self.assertEqual(self.client.get("/fa/sw.js").status_code, 404)

    def test_worker_precaches_the_local_gsap_vendor_files(self):
        body = (views.settings.BASE_DIR / "static" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("/static/js/vendor/gsap.min.js", body)
        self.assertIn("/static/js/vendor/ScrollTrigger.min.js", body)


class LocalVendorScriptTests(TestCase):
    """GSAP is served from our own static files, not a third-party CDN."""

    def test_home_loads_gsap_from_static_not_a_cdn(self):
        response = self.client.get(reverse("web:home"))
        self.assertContains(response, "/static/js/vendor/gsap.min.js")
        self.assertContains(response, "/static/js/vendor/ScrollTrigger.min.js")
        self.assertNotContains(response, "cdn.jsdelivr.net/npm/gsap")

    def test_vendor_files_exist_and_have_content(self):
        base = views.settings.BASE_DIR / "static" / "js" / "vendor"
        for name in ("gsap.min.js", "ScrollTrigger.min.js"):
            path = base / name
            self.assertTrue(path.exists(), path)
            self.assertGreater(path.stat().st_size, 10_000, path)
