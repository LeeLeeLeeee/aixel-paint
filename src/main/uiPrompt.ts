import { pieces, type Batch } from '../shared/ui'
const descriptions = {
  window:
    'squarish pause window, neat wooden frame with small red berries and green leaves attached at upper left corner only, plain light cream paper center',
  dialog:
    'wide rectangular dialogue panel, matching cream paper and thin wood border, simple rounded corners, red berry with leaf at upper left only',
  bubble:
    'light warm cream paper (identical to window) rounded rectangular speech bubble with dark brown outline, NO tail at all, flat sides',
  'button-normal': 'wide horizontal rounded rectangular honey gold button, wooden rim',
  'button-hover': 'same button highlighted coral red, exactly same dimensions',
  'button-pressed': 'same button depressed darker caramel, exactly same dimensions',
  'bar-frame':
    'long thin horizontal EMPTY health gauge, dark empty recessed trough, slim wooden border, NO fill or embellishments',
  'bar-fill':
    'long thin horizontal glossy bright vermilion RED with an uninterrupted thin horizontal lighter red reflection from left to right along entire upper edge, no spots, uniform vertical gradient, shiny like the heart, health fill strip, straight sides, NO frame, NO border, no empty area',
  'bubble-tail':
    'same pale warm paper cream as bubble above, small downward pointing TRIANGLE, dark brown stroke on slanted sides only, open flat top, detached speech tail ONLY',
  'heart-full': 'one plump bright red full heart with brown contour',
  'heart-empty':
    'identical heart silhouette with very dark muted matte brown hollow interior, faint brown contour, NO highlights',
  pointer: 'one tiny honey gold triangular arrowhead pointing RIGHT, dark outline'
}
export function uiPrompt(key: Batch) {
  const list = pieces(key)
  const layout =
    list.length === 1
      ? 'One isolated game UI piece, centered.'
      : `Exactly ${list.length} isolated game UI pieces arranged in a strict THREE equal columns by ${list.length / 3} equal rows grid on a portrait 1152x1536 sheet. One per cell in reading order, centered, no crossing cell boundaries. Keep at least 10% transparent margin INSIDE each cell on all four sides. `
  return (
    'Use image_gen once. Transparent PNG. ' +
    layout +
    ' For ALL materials, colors and decoration, the user description at the end overrides the example theme below. Keep decoration restricted to the same fixed corner. Match the reference brushwork and colors, smooth hand drawn charming 2D game interface. Do NOT draw the character or scene. Flat straight-on view, crisp cocoa linework. Keep centers plain opaque flat colors with ample blank space for lettering added later. Straight plain uniform edges for nine-slicing. No text, glyphs, numerals, sample words, characters, grids, cast shadows, scenery, extra icons or labels. ' +
    list.map((p, i) => i + 1 + '. ' + descriptions[p]).join('. ')
  )
}
