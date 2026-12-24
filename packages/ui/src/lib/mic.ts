/** Why the microphone could not be opened, for the person who tried. */
export function micProblem(error: unknown): string {
  return error instanceof DOMException && error.name === "NotAllowedError"
    ? "Allow the microphone for Tsumi in your browser's site settings, then try again."
    : "No working microphone was found on this device.";
}
