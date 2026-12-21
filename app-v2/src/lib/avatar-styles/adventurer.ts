/* one style per module so each becomes its own tree-shaken async chunk —
   importing the @dicebear/collection barrel directly would pull all 31 in. */
export { adventurer as style } from "@dicebear/collection";
