// The window's toBlob can wait for an idle period on every save.
// Encode on a worker so that a second stroke never waits on PNG compression.
self.onmessage = async ({ data: bitmap }: MessageEvent<ImageBitmap>) => {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
    const bytes = await (await canvas.convertToBlob()).arrayBuffer()
    self.postMessage(bytes, { transfer: [bytes] })
  } catch {
    self.postMessage(null)
  }
}
