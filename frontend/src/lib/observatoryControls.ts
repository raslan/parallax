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

/** A segment of a group with a 1px border: the group as a whole is the standard height. */
export const OB_SEGMENT = "h-8.5 px-3 pointer-coarse:h-10.5";
