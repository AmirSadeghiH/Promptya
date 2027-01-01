from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils.text import slugify


class Follow(models.Model):
    follower = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='following_relations'
    )

    following = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='follower_relations'
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["follower", "following"],
                name="unique_user_follow",
            ),
        ]
        indexes = [
            models.Index(
                fields=["follower", "-created_at"],
            ),
            models.Index(
                fields=["following", "-created_at"],
            ),
        ]

    def clean(self):
        if self.follower == self.following:
            raise ValidationError("Users cannot follow themselves.")

    def __str__(self):
        return f"{self.follower} follows {self.following}"



class Like(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='likes'
    )

    post = models.ForeignKey(
        'posts.Post',
        on_delete=models.CASCADE,
        related_name='likes'
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "post"],
                name="unique_user_post_like",
            ),
        ]
        indexes = [
            models.Index(
                fields=["post", "-created_at"],
            ),
        ]

    def __str__(self):
        return f"{self.user} likes {self.post}"



class Save(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='saved_posts'
    )

    post = models.ForeignKey(
        'posts.Post',
        on_delete=models.CASCADE,
        related_name='saves'
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "post"],
                name="unique_user_post_save",
            ),
        ]
        indexes = [

            models.Index(
                fields=["user", "-created_at"],
            ),

            models.Index(
                fields=["post", "-created_at"],
            ),
        ]

    def __str__(self):
        return f"{self.user} saved {self.post}"



class Comment(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="comments",
    )

    post = models.ForeignKey(
        "posts.Post",
        on_delete=models.CASCADE,
        related_name="comments",
    )

    content = models.TextField(
        max_length=2000,
    )

    is_hidden = models.BooleanField(
        default=False,
        help_text="Hidden by moderation. Hidden comments are not visible on posts.",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(
                fields=["post", "created_at"],
            ),
        ]

    def __str__(self):
        return f"{self.user} on {self.post}"


class PostView(models.Model):
    post = models.ForeignKey(
        "posts.Post",
        on_delete=models.CASCADE,
        related_name="view_events",
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="post_views",
        blank=True,
        null=True,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["post", "-created_at"]),
        ]

    def __str__(self):
        return f"View of {self.post}"


class PostCopy(models.Model):
    post = models.ForeignKey(
        "posts.Post",
        on_delete=models.CASCADE,
        related_name="copy_events",
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="post_copies",
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["post", "-created_at"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    def __str__(self):
        return f"Copy of {self.post} by {self.user}"


class Collection(models.Model):
    """A user-made group of posts, private or public.

    Collections are the "my prompts" shelf: a reader gathers prompts they want
    to keep or share without changing the global Save flag.  Each user owns
    their own namespace of slugs, so two people can both have "portraits".
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="collections",
    )

    name = models.CharField(max_length=80)

    slug = models.SlugField(max_length=100, blank=True)

    description = models.TextField(blank=True, default="")

    is_public = models.BooleanField(default=True)

    posts = models.ManyToManyField(
        "posts.Post",
        through="CollectionItem",
        related_name="collections",
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "slug"],
                name="unique_collection_slug_per_user",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
        ]

    def _unique_slug(self):
        base = slugify(self.name, allow_unicode=True) or "collection"
        base = base[:100]
        candidate = base
        suffix = 2
        qs = type(self).objects.filter(user=self.user).exclude(pk=self.pk)
        while qs.filter(slug=candidate).exists():
            tail = f"-{suffix}"
            candidate = f"{base[:100 - len(tail)]}{tail}"
            suffix += 1
        return candidate

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = self._unique_slug()
        return super().save(*args, **kwargs)

    @property
    def post_count(self):
        return self.items.count()

    def __str__(self):
        return f"{self.user} · {self.name}"


class CollectionItem(models.Model):
    collection = models.ForeignKey(
        Collection,
        on_delete=models.CASCADE,
        related_name="items",
    )

    post = models.ForeignKey(
        "posts.Post",
        on_delete=models.CASCADE,
        related_name="collection_items",
    )

    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-added_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["collection", "post"],
                name="unique_collection_post",
            ),
        ]

    def __str__(self):
        return f"{self.collection.name} · {self.post}"
