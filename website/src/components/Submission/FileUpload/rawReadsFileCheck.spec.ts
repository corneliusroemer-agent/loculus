import { gzipSync } from 'node:zlib';

import { describe, expect, it, vi } from 'vitest';

import { checkRawReadsFileHead, checkRawReadsFiles } from './rawReadsFileCheck';

const FASTQ = '@read1\nACGTACGTAC\n+\nIIIIIIIIII\n';
const bytes = (data: string | Buffer) => new Uint8Array(typeof data === 'string' ? Buffer.from(data) : data);

describe('checkRawReadsFileHead', () => {
    it.each(['reads.fastq.gz', 'reads.fq.gz', 'READS.FASTQ.GZ'])('accepts a correctly gzipped %s', async (name) => {
        expect(await checkRawReadsFileHead(name, bytes(gzipSync(FASTQ)))).toBeUndefined();
    });

    it('flags a file that is gzipped twice and says how to fix it', async () => {
        expect(await checkRawReadsFileHead('reads.fastq.gz', bytes(gzipSync(gzipSync(FASTQ))))).toBe(
            "reads.fastq.gz is gzip-compressed twice: decompressing it gives another gzip file. Remove the extra layer before uploading; on macOS or Linux, 'mv reads.fastq.gz reads.fastq.gz.gz && gunzip reads.fastq.gz.gz' leaves a correctly compressed file with the same name.",
        );
    });

    it('detects double gzip from the first 64 KiB of a large file', async () => {
        const large = 'x'.repeat(5_000_000);
        const doubleGzipped = gzipSync(gzipSync(large, { level: 0 }), { level: 0 });
        const message = await checkRawReadsFileHead('big.fastq.gz', bytes(doubleGzipped.subarray(0, 64 * 1024)));
        expect(message).toContain('gzip-compressed twice');
    });

    it('flags an uncompressed FASTQ', async () => {
        expect(await checkRawReadsFileHead('reads.fastq', bytes(FASTQ))).toBe(
            "reads.fastq is not compressed. Raw reads must be gzip-compressed: run 'gzip reads.fastq' and upload reads.fastq.gz instead.",
        );
    });

    it('flags a gzipped file whose name lacks .gz', async () => {
        expect(await checkRawReadsFileHead('reads.fq', bytes(gzipSync(FASTQ)))).toBe(
            'reads.fq is gzip-compressed, but its name does not end in .gz. Rename it to reads.fq.gz (and use that name in files.rawReads).',
        );
    });

    it('flags a plain FASTQ named .gz', async () => {
        expect(await checkRawReadsFileHead('reads.fastq.gz', bytes(FASTQ))).toContain(
            'is named .gz but is an uncompressed FASTQ file. Remove .gz from its name',
        );
    });

    it('flags a non-FASTQ file named .gz without the FASTQ hint', async () => {
        const message = await checkRawReadsFileHead('reads.fastq.gz', bytes('PK\u0003\u0004'));
        expect(message).toBe(
            'reads.fastq.gz is named .gz but is not gzip-compressed. Please gzip-compress it before uploading.',
        );
    });

    it.each(['reads.fastq.zst', 'reads.fq.bz2', 'reads.fastq.zip'])('flags %s as not gzip', async (name) => {
        expect(await checkRawReadsFileHead(name, bytes('anything'))).toContain('is not compressed with gzip');
    });

    it('leaves a truncated or corrupt gzip to processing', async () => {
        expect(await checkRawReadsFileHead('reads.fastq.gz', bytes(gzipSync(FASTQ).subarray(0, 4)))).toBeUndefined();
        expect(
            await checkRawReadsFileHead(
                'reads.fastq.gz',
                new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 255, 255]),
            ),
        ).toBeUndefined();
    });

    it.each(['reads.bam', 'notes.txt'])('does not check %s', async (name) => {
        expect(await checkRawReadsFileHead(name, bytes('anything'))).toBeUndefined();
    });
});

describe('checkRawReadsFiles', () => {
    const picked = (content: BlobPart, displayName: string) => ({
        file: new File([content], displayName.split('/').pop()!),
        displayName,
    });

    it('reports every problem file by its display name and nothing for good ones', async () => {
        const messages = await checkRawReadsFiles([
            picked(gzipSync(FASTQ), 'sub1/reads.fastq.gz'),
            picked(gzipSync(gzipSync(FASTQ)), 'sub2/reads.fastq.gz'),
            picked(FASTQ, 'sub3/reads.fastq'),
        ]);
        expect(messages).toHaveLength(2);
        expect(messages[0]).toMatch(/^sub2\/reads\.fastq\.gz is gzip-compressed twice/);
        expect(messages[1]).toMatch(/^sub3\/reads\.fastq is not compressed/);
    });

    it('skips the check quietly when the browser has no DecompressionStream', async () => {
        vi.stubGlobal('DecompressionStream', undefined);
        try {
            expect(await checkRawReadsFiles([picked(gzipSync(gzipSync(FASTQ)), 'reads.fastq.gz')])).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('skips a file that cannot be read', async () => {
        const file = new File([FASTQ], 'reads.fastq');
        vi.spyOn(file, 'slice').mockImplementation(() => {
            throw new Error('NotReadableError');
        });
        expect(await checkRawReadsFiles([{ file, displayName: 'reads.fastq' }])).toEqual([]);
    });

    it('reads at most 4 files at a time', async () => {
        let inFlight = 0;
        let maxInFlight = 0;
        const files = Array.from({ length: 20 }, (_, i) => {
            const file = new File([FASTQ], `r${i}.fastq`);
            const originalSlice = file.slice.bind(file);
            vi.spyOn(file, 'slice').mockImplementation((start, end) => {
                const blob = originalSlice(start, end);
                const originalArrayBuffer = blob.arrayBuffer.bind(blob);
                blob.arrayBuffer = async () => {
                    inFlight++;
                    maxInFlight = Math.max(maxInFlight, inFlight);
                    await new Promise((resolve) => setTimeout(resolve, 1));
                    inFlight--;
                    return originalArrayBuffer();
                };
                return blob;
            });
            return { file, displayName: file.name };
        });
        expect(await checkRawReadsFiles(files)).toHaveLength(20);
        expect(maxInFlight).toBe(4);
    });
});
