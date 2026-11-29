package com.lucida.core

/**
 * A Compose (or any non-View) region tagged for autocapture, in screen dp: a [name] with allow-listable [props], or
 * the [noCapture] / [noRageTap] flags. Compose content is one View, so the tap adapter asks [AutocaptureTags] for the
 * tags under the finger and puts them in front of the View chain.
 */
data class AutocaptureTag(
    val rect: MaskRect,
    val name: String? = null,
    val props: Map<String, String> = emptyMap(),
    val noCapture: Boolean = false,
    val noRageTap: Boolean = false,
)

/** Registry the Compose autocapture modifiers write to; entries are keyed by an opaque owner and removed on dispose. */
object AutocaptureTags {
    private val tags = LinkedHashMap<Any, AutocaptureTag>()

    @Synchronized fun set(owner: Any, tag: AutocaptureTag) {
        tags[owner] = tag
    }

    @Synchronized fun remove(owner: Any) {
        tags.remove(owner)
    }

    @Synchronized fun clear() = tags.clear()

    /** Chain elements for the registered tags under ([x], [y]) screen dp, innermost first. */
    fun chainAt(x: Double, y: Double, cfg: AutocaptureConfig): List<Element> = chain(synchronized(this) { tags.values.toList() }, x, y, cfg)

    /** Tags containing the point, smallest area first (the innermost composable), mapped to [Autocapture] elements. */
    fun chain(tags: List<AutocaptureTag>, x: Double, y: Double, cfg: AutocaptureConfig): List<Element> =
        tags.filter { x >= it.rect.x && x < it.rect.x + it.rect.width && y >= it.rect.y && y < it.rect.y + it.rect.height }
            .sortedBy { it.rect.width.toLong() * it.rect.height }
            .map { t ->
                when {
                    t.noCapture -> Element(ViewKind.CONTAINER, "compose", tag = cfg.noCaptureMarker)
                    t.noRageTap -> Element(ViewKind.CONTAINER, "compose", tag = cfg.noRageTapMarker)
                    else -> Element(ViewKind.BUTTON, t.name ?: "compose", t.name, props = t.props + ("class" to "Compose"))
                }
            }
}
