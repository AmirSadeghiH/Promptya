from django.contrib import admin

from core.models import AuditLog, SiteBanner


@admin.register(SiteBanner)
class SiteBannerAdmin(admin.ModelAdmin):
    """Edit the single announcement banner; there is never a list to manage."""

    list_display = ("enabled", "message", "action_label", "action_url", "updated_at")
    fieldsets = (
        (
            "Banner",
            {
                "fields": ("enabled",),
                "description": "Turn the announcement on or off across the whole site.",
            },
        ),
        (
            "Message",
            {
                "fields": ("message", "message_fa"),
                "description": "The Persian copy is used on /fa/ pages when it is filled in.",
            },
        ),
        (
            "Action link",
            {
                "fields": ("action_label", "action_label_fa", "action_url"),
                "description": "Optional. Leave the label empty to show the banner without a link.",
            },
        ),
    )

    def has_add_permission(self, request):
        # The banner is a singleton: once it exists, the admin edits it rather
        # than adding another one that would never be rendered.
        return not SiteBanner.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        # Go straight to the single object instead of showing a one-row list.
        banner = SiteBanner.load()
        if banner is not None:
            from django.shortcuts import redirect

            return redirect("admin:core_sitebanner_change", banner.pk)
        return super().changelist_view(request, extra_context)


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "target_user", "target_post", "target_comment")
    list_filter = ("action", "created_at")
    search_fields = ("actor__username", "target_user__username", "metadata")
    readonly_fields = ("actor", "action", "target_user", "target_post", "target_comment",
                       "target_challenge", "target_completion", "metadata", "ip_address",
                       "user_agent", "created_at")
    date_hierarchy = "created_at"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False