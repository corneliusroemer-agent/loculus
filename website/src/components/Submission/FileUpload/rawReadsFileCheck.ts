/**
 * Catches common raw-reads compression mistakes when files are picked, before they are uploaded.
 * Raw-reads processing checks the same after submission; keep the messages in step with
 * raw-reads-processing/src/raw_reads_processing/file_format_validation.py.
 */

export const RAW_READS_FILE_CATEGORY = 'rawReads';

const HEAD_BYTES = 64 * 1024;
const GZIP_MAGIC = [0x1f, 0x8b];
const FASTQ_START = 0x40; // '@'

const isGzip = (bytes: Uint8Array) => bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1];

/** The first `count` bytes of a gzip stream, or undefined if they cannot be decompressed. */
const decompressedHead = async (gzipped: Uint8Array, count: number): Promise<Uint8Array | undefined> => {
    const reader = new Blob([gzipped as Uint8Array<ArrayBuffer>])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'))
        .getReader();
    const chunks: number[] = [];
    try {
        while (chunks.length < count) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(...value.subarray(0, count - chunks.length));
        }
    } catch {
        // Only the start of the file is read, so the stream may end early or be corrupt; processing reports that.
        return chunks.length >= count ? Uint8Array.from(chunks) : undefined;
    } finally {
        reader.cancel().catch(() => undefined);
    }
    return Uint8Array.from(chunks);
};

/** Returns a message describing what is wrong with a raw-reads file, given its name and first bytes. */
export const checkRawReadsFileHead = async (fileName: string, head: Uint8Array): Promise<string | undefined> => {
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith('.fastq') || lowerName.endsWith('.fq')) {
        return isGzip(head)
            ? `${fileName} is gzip-compressed, but its name does not end in .gz. Rename it to ${fileName}.gz (and use that name in files.rawReads).`
            : `${fileName} is not compressed. Raw reads must be gzip-compressed: run 'gzip ${fileName}' and upload ${fileName}.gz instead.`;
    }

    if (/\.(fastq|fq)\.(zst|bz2|xz|zip|lz4|7z)$/.test(lowerName)) {
        return `${fileName} is not compressed with gzip. Raw reads must be gzip-compressed (.fastq.gz or .fq.gz): decompress it and compress it again with gzip.`;
    }

    if (lowerName.endsWith('.fastq.gz') || lowerName.endsWith('.fq.gz')) {
        if (!isGzip(head)) {
            return head[0] === FASTQ_START
                ? `${fileName} is named .gz but is an uncompressed FASTQ file. Remove .gz from its name and compress it with gzip, which adds .gz again.`
                : `${fileName} is named .gz but is not gzip-compressed. Please gzip-compress it before uploading.`;
        }
        const inner = await decompressedHead(head, GZIP_MAGIC.length);
        if (inner !== undefined && isGzip(inner)) {
            return `${fileName} is gzip-compressed twice: decompressing it gives another gzip file. Remove the extra layer before uploading; on macOS or Linux, 'mv ${fileName} ${fileName}.gz && gunzip ${fileName}.gz' leaves a correctly compressed file with the same name.`;
        }
    }

    return undefined;
};

const CONCURRENT_READS = 4;

/** A picked file and the name to show for it: its path inside the uploaded folder, or its file name. */
export type PickedRawReadsFile = { file: File; displayName: string };

const checkPickedFile = async ({ file, displayName }: PickedRawReadsFile): Promise<string | undefined> => {
    try {
        const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
        return await checkRawReadsFileHead(displayName, head);
    } catch {
        // E.g. no DecompressionStream in this browser, or the file changed on disk: processing checks it anyway.
        return undefined;
    }
};

/** Returns one message per raw-reads file with a problem that can be seen from its first bytes. */
export const checkRawReadsFiles = async (files: PickedRawReadsFile[]): Promise<string[]> => {
    const results: (string | undefined)[] = new Array<string | undefined>(files.length);
    let next = 0;
    const worker = async () => {
        while (next < files.length) {
            const index = next++;
            results[index] = await checkPickedFile(files[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENT_READS, files.length) }, worker));
    return results.filter((message): message is string => message !== undefined);
};
