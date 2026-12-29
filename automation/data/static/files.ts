/** Small synthetic upload fixtures generated in memory (no binary files in the repo). */
export const pdfFile = (name = 'kyc.pdf') => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% synthetic kyc document\n%%EOF') });
export const pngFile = (name = 'kyc.png') => ({ name, mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex') });
export const textFile = (name = 'kyc.txt') => ({ name, mimeType: 'text/plain', buffer: Buffer.from('not allowed') });
export const oversizeFile = () => ({ name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2 * 1024 * 1024 + 10, 0x41) });
