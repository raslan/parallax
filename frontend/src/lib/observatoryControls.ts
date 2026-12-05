/**
 * Observatory's one size for a control: 36px tall (44px under a finger) with 12px at the sides.
 * 12px keeps the two switches of a page's control row side by side at 375px.
 * Every button, switch, select and chip that draws a box takes its size from here. Controls laid
 * over a picture and the audio transport keep their own.
 */
export const OB_HEIGHT = "h-9 pointer-coarse:h-11";

export const OB_CONTROL = `${OB_HEIGHT} px-3`;

/** A control that is only an icon: square. */
export const OB_ICON_CONTROL = `${OB_HEIGHT} w-9 shrink-0 px-0 pointer-coarse:w-11`;

/**
 * A control in the header: no box of its own until it is pointed at, like the icon buttons of
 * Parallax's header. The caller gives the size, the display and the text colour.
 */
export const OB_HEADER_CONTROL =
  "items-center rounded-md transition-colors hover:bg-[hsl(var(--sidebar-accent))] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** A segment of a group with a 1px border: the group as a whole is the standard height. */
export const OB_SEGMENT = "h-8.5 px-3 pointer-coarse:h-10.5";

/** The same inside a group that also keeps 2px of padding around its segments. */
export const OB_INSET_SEGMENT = "h-7.5 px-3 pointer-coarse:h-9.5";
