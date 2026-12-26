import QRCode from 'qrcode';

/**
 * Menghasilkan matriks QR Code standar ISO/IEC 18004 (boolean[][], true = modul gelap)
 * Menggunakan library `qrcode` agar valid di semua versi & panjang URL.
 */
export function generateQRMatrix(text: string): boolean[][] {
  const input = text && text.trim().length > 0 ? text.trim() : 'https://ezpos.app';
  const qr = QRCode.create(input, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(data[r * size + c]));
    }
    matrix.push(row);
  }
  return matrix;
}
