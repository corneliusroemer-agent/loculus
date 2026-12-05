import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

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
    it('reports every problem file and nothing for good ones', async () => {
        const files = [
            new File([gzipSync(FASTQ)], 'good.fastq.gz'),
            new File([gzipSync(gzipSync(FASTQ))], 'double.fastq.gz'),
            new File([FASTQ], 'plain.fastq'),
        ];
        const messages = await checkRawReadsFiles(files);
        expect(messages).toHaveLength(2);
        expect(messages[0]).toMatch(/^double\.fastq\.gz is gzip-compressed twice/);
        expect(messages[1]).toMatch(/^plain\.fastq is not compressed/);
    });
});
