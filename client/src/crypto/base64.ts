export function toBase64(arr: Uint8Array): string {
  return btoa(String.fromCharCode(...arr));
}

export function fromBase64(str: string): Uint8Array {
  return Uint8Array.from(atob(str), c => c.charCodeAt(0));
}
