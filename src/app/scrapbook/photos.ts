// Shrink a photo before upload so stored data URLs stay small, and re-encode
// anything that isn't a plain web image (the server takes png, jpeg, gif, webp
// and avif). Resolves to a data URL, or null if the browser can't decode it.
export function downscale(file: File, maxPx = 1000): Promise<string | null> {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
        if (scale === 1 && /^data:image\/(png|jpeg|gif|webp|avif);/.test(dataUrl)) return resolve(dataUrl);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
