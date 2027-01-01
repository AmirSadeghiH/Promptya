from django.urls import path

from interactions import collection_views

app_name = "collections"

urlpatterns = [
    path("", collection_views.collections_api, name="list"),
    path("<int:collection_id>/posts/<int:post_id>/", collection_views.collection_post, name="post"),
    path("<int:collection_id>/delete/", collection_views.collection_delete, name="delete"),
]
