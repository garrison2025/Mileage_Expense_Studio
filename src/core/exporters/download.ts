export function triggerBinaryDownload(filename: string, buffer: ArrayBuffer | Uint8Array, mime: string): void {
  const copy = buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer);
  const blob = new Blob([copy.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
