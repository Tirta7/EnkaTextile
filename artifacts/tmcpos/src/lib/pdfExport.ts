import * as htmlToImage from "html-to-image";

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(new ArrayBuffer(totalLen));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

interface JpegPage {
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

/**
 * Membangun file PDF 1.4 standar (A4 Portrait) berisi 1 atau lebih halaman gambar JPEG tajam.
 * Tanpa dependency tambahan, mendukung multi-halaman otomatis.
 */
function buildPdfFromJpegPages(pages: JpegPage[]): Blob {
  const encoder = new TextEncoder();
  const enc = (str: string) => encoder.encode(str);

  const A4_W = 595.28;
  const A4_H = 841.89;
  const MARGIN = 24;
  const PRINT_W = A4_W - MARGIN * 2;
  const PRINT_H = A4_H - MARGIN * 2;

  const chunks: Uint8Array[] = [];
  let currentOffset = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    currentOffset += b.length;
  };
  const pushStr = (s: string) => pushBytes(enc(s));

  // PDF Header + binary marker
  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object numbering:
  // 1 = Catalog
  // 2 = Pages
  // For each page i (0..N-1):
  //   pageObjId    = 3 + i * 3
  //   contentObjId = 4 + i * 3
  //   imageObjId   = 5 + i * 3
  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  const startObj = (id: number) => {
    offsets[id] = currentOffset;
    pushStr(`${id} 0 obj\n`);
  };

  // Obj 1: Catalog
  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Obj 2: Pages
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);

  // Pages + Contents + Images
  pages.forEach((page, i) => {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;

    // Fit image inside A4 printable area preserving aspect ratio
    const scale = Math.min(PRINT_W / page.widthPx, PRINT_H / page.heightPx);
    const drawW = page.widthPx * scale;
    const drawH = page.heightPx * scale;
    const drawX = MARGIN + (PRINT_W - drawW) / 2;
    const drawY = A4_H - MARGIN - drawH;

    // Page object
    startObj(pageObjId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] ` +
      `/Resources << /XObject << /Im${i} ${imageObjId} 0 R >> >> ` +
      `/Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    // Content stream
    const streamStr = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im${i} Do\nQ\n`;
    const streamBytes = enc(streamStr);
    startObj(contentObjId);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr("endstream\nendobj\n");

    // Image XObject
    startObj(imageObjId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\nstream\n`
    );
    pushBytes(page.bytes);
    pushStr("\nendstream\nendobj\n");
  });

  // Cross-reference table
  const xrefOffset = currentOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }

  // Trailer
  pushStr(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob([concatChunks(chunks)], { type: "application/pdf" });
}

/**
 * Render elemen HTML ke PDF A4 (multi-halaman otomatis) dan langsung unduh file .pdf
 */
export async function downloadElementAsPdf(
  element: HTMLElement,
  filename: string,
  widthPx: number = 820
): Promise<void> {
  const targetHeight = Math.max(element.offsetHeight, element.scrollHeight);
  const fullCanvas = await htmlToImage.toCanvas(element, {
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    skipFonts: true,
    width: widthPx,
    height: targetHeight,
    style: { transform: "none", margin: "0" },
  });

  const canvasW = fullCanvas.width;
  const canvasH = fullCanvas.height;

  // Proporsi area cetak A4 (547.28 x 793.89 pt)
  const a4PrintRatio = (841.89 - 48) / (595.28 - 48);
  const maxPageHeightPx = Math.floor(canvasW * a4PrintRatio);

  const pages: JpegPage[] = [];
  let yOffset = 0;

  while (yOffset < canvasH) {
    const sliceH = Math.min(maxPageHeightPx, canvasH - yOffset);
    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = canvasW;
    sliceCanvas.height = sliceH;
    const ctx = sliceCanvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvasW, sliceH);
      ctx.drawImage(fullCanvas, 0, yOffset, canvasW, sliceH, 0, 0, canvasW, sliceH);
    }
    const dataUrl = sliceCanvas.toDataURL("image/jpeg", 0.94);
    const base64 = dataUrl.split(",")[1] || "";
    pages.push({
      bytes: base64ToUint8Array(base64),
      widthPx: canvasW,
      heightPx: sliceH,
    });
    yOffset += sliceH;
  }

  const pdfBlob = buildPdfFromJpegPages(pages);
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}
