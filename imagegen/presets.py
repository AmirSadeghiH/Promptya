"""Style presets the studio offers for the configured image model.

A preset is a small piece of prompt craft, not a separate generation flow:
clicking one fills or extends the composer, and the request still goes through
the normal generate endpoint, credit charge and verifier.
"""

_FAMILIES = (
    ("zimage", ("z-image", "zimage", "z_image")),
    ("flux", ("flux",)),
    ("sdxl", ("sdxl", "stable diffusion", "stable-diffusion")),
    ("openai", ("dall", "gpt-image", "gpt image")),
    ("midjourney", ("midjourney", "mj")),
)

_PRESETS = {
    "zimage": [
        ("photoreal", "Photoreal", "عکاسی واقع‌گرا",
         "Portrait of a baker at dawn in a warm kitchen",
         ", photorealistic, natural window light, 50mm lens, fine skin detail"),
        ("cinematic", "Cinematic", "سینمایی",
         "A lone cyclist crossing a neon bridge in the rain",
         ", cinematic still, anamorphic lens, dramatic rim light, shallow depth of field"),
        ("stylized3d", "Stylized 3D", "سه‌بعدی سبک‌دار",
         "A tiny floating island with a lighthouse and one tree",
         ", stylized 3D render, soft global illumination, clay-like materials, clean background"),
        ("poster", "Poster", "پوستر",
         "A jazz festival under a giant paper moon",
         ", minimal graphic poster, bold shapes, two-colour palette, generous negative space"),
    ],
    "flux": [
        ("photoreal", "Photoreal", "عکاسی واقع‌گرا",
         "A morning market street after rain",
         ", ultra realistic photograph, wet reflections, overcast soft light, 35mm"),
        ("editorial", "Editorial", "مجله‌ای",
         "A ceramic artist in her sunlit studio",
         ", editorial portrait, muted earthy palette, natural texture, medium format"),
        ("neon", "Neon noir", "نئون نوآر",
         "A detective waiting at a late-night diner",
         ", neon noir, magenta and cyan practical lights, rain haze, film grain"),
        ("watercolor", "Watercolor", "آبرنگ",
         "A lighthouse on a cliff with seabirds",
         ", delicate watercolour wash, visible paper grain, soft bleeding edges"),
    ],
    "sdxl": [
        ("anime", "Anime", "انیمه",
         "A student running to catch the train at sunset",
         ", anime key visual, clean line art, vibrant cel shading, detailed background"),
        ("painting", "Digital painting", "نقاشی دیجیتال",
         "An ancient library inside a hollow tree",
         ", digital painting, painterly brush strokes, warm rim light, rich atmosphere"),
        ("concept", "Concept art", "کانسپت آرت",
         "A desert city built around a crashed starship",
         ", concept art, matte painting, scale cues, hazy atmospheric perspective"),
        ("photoreal", "Photoreal", "عکاسی واقع‌گرا",
         "A quiet harbour town at blue hour",
         ", photorealistic, blue hour, long exposure, crisp detail"),
    ],
    "openai": [
        ("product", "Product shot", "عکس محصول",
         "A glass serum bottle on a stone pedestal",
         ", studio product photography, softbox light, subtle reflection, seamless backdrop"),
        ("storybook", "Storybook", "کتاب قصه",
         "A fox sharing a lantern with a hedgehog",
         ", children's storybook illustration, warm gouache, gentle texture"),
        ("vector", "Minimal vector", "وکتور مینیمال",
         "A coffee cup with steam shaped like a leaf",
         ", flat minimal vector illustration, 2 flat colours, clean geometric shapes"),
        ("photoreal", "Photoreal", "عکاسی واقع‌گرا",
         "A chef plating a dessert in a small bistro",
         ", photorealistic, natural light, candid moment, 50mm"),
    ],
    "midjourney": [
        ("cinematic", "Cinematic", "سینمایی",
         "A train crossing a snowy valley at dusk",
         ", cinematic still, wide shot, moody sky, 35mm film grain"),
        ("fantasy", "Fantasy", "فانتزی",
         "A floating castle above a sea of clouds",
         ", epic fantasy matte painting, god rays, intricate architecture"),
        ("isometric", "Isometric", "ایزومتریک",
         "A corner bookshop with a rooftop garden",
         ", isometric miniature diorama, soft shadows, pastel palette"),
        ("film", "Analog film", "فیلم آنالوگ",
         "Friends laughing on a rooftop at golden hour",
         ", analog 35mm film photo, warm highlights, slight halation"),
    ],
    "default": [
        ("photoreal", "Photoreal", "عکاسی واقع‌گرا",
         "A quiet street in the early morning light",
         ", photorealistic, natural light, sharp detail"),
        ("cinematic", "Cinematic", "سینمایی",
         "A traveller looking at a distant city on fire",
         ", cinematic still, dramatic lighting, shallow depth of field"),
        ("illustration", "Illustration", "تصویرسازی",
         "A greenhouse full of oversized flowers",
         ", digital illustration, rich colours, soft texture"),
        ("product", "Product shot", "عکس محصول",
         "A glass bottle of perfume on a marble slab",
         ", studio product photography, softbox light, clean backdrop"),
    ],
}

_FAMILY_LABEL = {family: family for family, _ in _FAMILIES}


def model_family(model: str) -> str:
    lowered = (model or "").lower()
    for family, needles in _FAMILIES:
        if any(needle in lowered for needle in needles):
            return family
    return "default"


def presets_for_model(model: str, lang: str = "en") -> list[dict]:
    """Presets for *model*, localized for ``lang`` (en or fa)."""
    family = model_family(model)
    rows = _PRESETS.get(family) or _PRESETS["default"]
    fa = lang == "fa"
    return [
        {
            "key": key,
            "label": label_fa if fa else label_en,
            "sample": sample,
            "suffix": suffix,
            "model_family": family,
        }
        for key, label_en, label_fa, sample, suffix in rows
    ]
