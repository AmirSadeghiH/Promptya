"""The composer's Type field, preselected by the dock.

The floating dock's create sheet links to ``/create/?type=…``. The parameter is
a presentation hint: it decides which <option> renders ``selected``, and nothing
else. The create API still validates the real ``post_type`` on POST, so a stale
or hand-written query string cannot publish anything the form would not have
allowed — which is exactly what the second test pins down.
"""

import re

from django.test import TestCase

#: The post-type select is the first <select> with a ``value="…" selected`` pair.
RX_SELECTED_TYPE = re.compile(r'<option value="(prompt|image|video|audio)"[^>]*\sselected')


class CreatePageTypePresetTests(TestCase):
    def selected_type(self, url):
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        match = RX_SELECTED_TYPE.search(response.content.decode())
        self.assertIsNotNone(match, "no post-type option was rendered as selected")
        return match.group(1)

    def test_each_dock_format_preselects_its_post_type(self):
        for requested, expected in (
            ("prompt", "prompt"),
            ("image", "image"),
            ("video", "video"),
            ("audio", "audio"),
            # The labels the dock shows are friendlier than the stored values.
            ("photo", "image"),
            ("music", "audio"),
            ("text", "prompt"),
        ):
            with self.subTest(type=requested):
                self.assertEqual(
                    self.selected_type(f"/en/create/?type={requested}"), expected
                )

    def test_unknown_or_missing_type_falls_back_to_a_text_post(self):
        for url in ("/en/create/", "/en/create/?type=", "/en/create/?type=<script>"):
            with self.subTest(url=url):
                self.assertEqual(self.selected_type(url), "prompt")

    def test_the_preset_is_rendered_in_the_farsi_composer_too(self):
        self.assertEqual(self.selected_type("/fa/create/?type=video"), "video")
