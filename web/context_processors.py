"""Context processors exposing language, direction, UI strings and site entities."""

import json

from django.templatetags.static import static
from django.urls import Resolver404, resolve
from django.utils import translation

from web.i18n_strings import LANG_COOKIE, STRINGS
from web.seo import (
    DEFAULT_LANGUAGE,
    LANGUAGES,
    absolute_media_url,
    absolute_path,
    active_language,
    language_direction,
    language_path,
    neutral_path,
    organization_node,
    seo_strings,
    website_node,
)


def ui_prefs(request):
    """Expose the render language and its strings to every template.

    The language comes from :func:`web.seo.active_language`, which
    ``web.middleware.LanguageMiddleware`` already resolved from the URL prefix
    first and the cookie second.  Reading the resolved value here (rather than
    re-reading the cookie) is what keeps ``<html lang>``, ``dir``, the page copy
    and the canonical URL from ever disagreeing about which language is being
    served.
    """
    lang = active_language(request)
    other = next((code for code in LANGUAGES if code != lang), lang)
    return {
        "lang": lang,
        "dir": language_direction(lang),
        "i18n": STRINGS[lang],
        "i18n_json": json.dumps(STRINGS),
        # The languages the site is published in, and the one hreflang's
        # x-default points at. Templates need both to emit a complete,
        # reciprocal alternate set.
        "site_languages": LANGUAGES,
        "default_language": DEFAULT_LANGUAGE,
        "lang_cookie": LANG_COOKIE,
        # The same page in the other language. The switch navigates here rather
        # than reloading, because a reload keeps the old /en/ prefix and the
        # prefix outranks the cookie.
        "lang_switch_url": _with_query(_switch_path(request, other), request),
    }


def _switch_path(request, other):
    """The current page addressed for *other* — when that address exists.

    ``language_path`` always prefixes, which is exactly what the crawlable page
    routes want: ``/explore/`` becomes ``/fa/explore/``. The auth pages are
    deliberately mounted once, outside ``i18n_patterns`` (``core/urls.py``), so
    ``/fa/login/`` resolves to nothing and the toggle would have 404'd on Log in
    and Sign up. A route with no counterpart in the other language keeps its own
    path instead: ``static/js/i18n.js`` writes the language cookie just before
    it navigates, and ``LanguageMiddleware`` reads that cookie back, so the same
    URL comes down rendered in the other language.
    """
    candidate = language_path(request.path, other)
    with translation.override(other):
        try:
            resolve(candidate)
        except Resolver404:
            return neutral_path(request)
    return candidate


def _with_query(path, request):
    query = request.META.get("QUERY_STRING", "")
    return f"{path}?{query}" if query else path


def site_banner(request):
    """The admin-managed announcement banner, resolved for this language.

    A missing row, a disabled row and an empty message all mean "no banner";
    the template never has to know which one it was. Persian copy falls back to
    the English copy so a half-translated announcement still says something.
    """
    from core.models import SiteBanner

    banner = SiteBanner.load()
    if banner is None or not banner.enabled:
        return {"site_banner": None}

    lang = active_language(request)
    message = banner.message_fa if lang == "fa" and banner.message_fa else banner.message
    if not message:
        return {"site_banner": None}

    label = banner.action_label_fa if lang == "fa" and banner.action_label_fa else banner.action_label
    return {
        "site_banner": {
            "message": message,
            "action_label": label,
            "action_url": banner.action_url,
            "storage_key": banner.storage_key,
        }
    }


def seo_prefs(request):
    """The site-wide half of the SEO context.

    Page-specific metadata — title, description, robots directive, Open Graph
    image, the page's own structured data — is built by the view, which is the
    only place that knows what the page is.  The pieces that are identical on
    every page belong here so that no view can forget them and no template has to
    rebuild them:

    * ``site_website_node`` / ``site_organization_node`` — the two entities every
      page's graph is tied to by ``@id``.
    * ``site_origin`` — the one origin absolute URLs are built from, exposed so a
      template never has to reach for ``request.get_host()``.
    """
    return {
        "site_website_node": website_node(request),
        "site_organization_node": organization_node(request),
        "site_origin": absolute_path("/", request),
        "default_og_image": absolute_media_url(static("icons/icon-512.png"), request),
        "seo_labels": seo_strings(active_language(request)),
    }
