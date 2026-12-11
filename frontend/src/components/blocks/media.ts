// Видео: YouTube/VK/Rutube — в iframe, прямой файл — в <video>.
export function videoEmbed(url: string): { kind: "iframe" | "video"; src: string } {
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);
  if (yt) return { kind: "iframe", src: `https://www.youtube.com/embed/${yt[1]}` };
  const vk = url.match(/vk(?:video)?\.com\/video(-?\d+_\d+)/);
  if (vk) {
    const [oid, id] = vk[1].split("_");
    return { kind: "iframe", src: `https://vk.com/video_ext.php?oid=${oid}&id=${id}&hd=2` };
  }
  const rutube = url.match(/rutube\.ru\/video\/([\w]+)/);
  if (rutube) return { kind: "iframe", src: `https://rutube.ru/play/embed/${rutube[1]}` };
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return { kind: "iframe", src: `https://player.vimeo.com/video/${vimeo[1]}` };
 // Google Drive: ролик показывается через iframe /preview
  const drive = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (drive) return { kind: "iframe", src: `https://drive.google.com/file/d/${drive[1]}/preview` };
  const driveOpen = url.match(/drive\.google\.com\/open\?id=([\w-]+)/);
  if (driveOpen) return { kind: "iframe", src: `https://drive.google.com/file/d/${driveOpen[1]}/preview` };
  return { kind: "video", src: url };
}
