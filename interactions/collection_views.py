"""JSON endpoints for a reader's own collections.

Collections are private-by-ownership: every query filters on ``request.user``
so an id from another account is a 404, never a cross-account read or write.
"""

import json

from django.contrib.auth.decorators import login_required
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from core.ratelimit import rate_limit_user
from interactions.models import Collection, CollectionItem
from posts.models import Post

MAX_COLLECTIONS_PER_USER = 50


def _payload(collection, *, post_count=None):
    return {
        "id": collection.pk,
        "name": collection.name,
        "slug": collection.slug,
        "description": collection.description,
        "is_public": collection.is_public,
        "post_count": collection.post_count if post_count is None else post_count,
        "url": f"/collections/{collection.user.username}/{collection.slug}/",
    }


def _read_json(request):
    if not request.body:
        return {}
    try:
        data = json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


@login_required
@rate_limit_user("collection_write", limit=30, window_seconds=60, error_message="Too many collection changes. Slow down.")
@require_http_methods(["GET", "POST"])
def collections_api(request):
    if request.method == "GET":
        rows = request.user.collections.all()
        return JsonResponse({"results": [_payload(row) for row in rows]})

    data = _read_json(request)
    if data is None:
        return JsonResponse({"error": "Invalid JSON body."}, status=400)

    name = " ".join(str(data.get("name") or "").split())
    if not name:
        return JsonResponse({"errors": {"name": "A collection name is required."}}, status=400)
    if len(name) > 80:
        return JsonResponse({"errors": {"name": "Keep the name under 80 characters."}}, status=400)

    if request.user.collections.count() >= MAX_COLLECTIONS_PER_USER:
        return JsonResponse(
            {"error": f"You can keep at most {MAX_COLLECTIONS_PER_USER} collections."},
            status=400,
        )

    description = str(data.get("description") or "").strip()[:500]
    is_public = not (
        data.get("is_public") is False
        or str(data.get("is_public", "")).lower() in ("false", "0", "off", "no")
    )

    try:
        with transaction.atomic():
            collection = Collection.objects.create(
                user=request.user,
                name=name,
                description=description,
                is_public=is_public,
            )
    except IntegrityError:
        return JsonResponse({"error": "Could not create the collection."}, status=400)

    return JsonResponse({"collection": _payload(collection, post_count=0)}, status=201)


@login_required
@rate_limit_user("collection_write", limit=30, window_seconds=60, error_message="Too many collection changes. Slow down.")
@require_http_methods(["POST", "DELETE"])
def collection_post(request, collection_id, post_id):
    collection = Collection.objects.filter(pk=collection_id, user=request.user).first()
    if collection is None:
        return JsonResponse({"error": "Collection not found."}, status=404)
    post = Post.objects.visible().filter(pk=post_id).first()
    if post is None:
        return JsonResponse({"error": "Post not found."}, status=404)

    if request.method == "POST":
        CollectionItem.objects.get_or_create(collection=collection, post=post)
        in_collection = True
    else:
        CollectionItem.objects.filter(collection=collection, post=post).delete()
        in_collection = False

    return JsonResponse(
        {
            "collection_id": collection.pk,
            "post_id": post.pk,
            "in_collection": in_collection,
            "post_count": collection.post_count,
        }
    )


@login_required
@rate_limit_user("collection_write", limit=30, window_seconds=60, error_message="Too many collection changes. Slow down.")
@require_http_methods(["POST", "DELETE"])
def collection_delete(request, collection_id):
    collection = Collection.objects.filter(pk=collection_id, user=request.user).first()
    if collection is None:
        return JsonResponse({"error": "Collection not found."}, status=404)
    collection.delete()
    return JsonResponse({"deleted": True, "id": collection_id})
