// Мост синхронизации рисунков поверх изображений между участниками комнаты.
let sender: ((msg: Record<string, unknown>) => void) | null = null;
export const ANNOTATION_EVENT = "vvlab:annotation";
export const ANNOTATION_SEND_EVENT = "vvlab:annotation-send";

export function setAnnotationSender(fn: ((msg: Record<string, unknown>) => void) | null) {
  sender = fn;
}

export function sendAnnotation(msg: Record<string, unknown>) {
  sender?.(msg);
  window.dispatchEvent(new CustomEvent(ANNOTATION_SEND_EVENT, { detail: msg }));
}

export function receiveAnnotation(msg: Record<string, unknown>) {
  window.dispatchEvent(new CustomEvent(ANNOTATION_EVENT, { detail: msg }));
}
