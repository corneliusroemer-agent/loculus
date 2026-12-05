import { describe, expect, test } from 'vitest';

import { buildAccessionMatchReport, formatAccessionMatchReport, parseAccessionList } from './accessionList.ts';

describe('parseAccessionList', () => {
    test('splits on newlines, commas, semicolons, tabs and spaces', () => {
        expect(parseAccessionList('A1\nA2,A3;A4\tA5 A6\r\nA7').accessions).toEqual([
            'A1',
            'A2',
            'A3',
            'A4',
            'A5',
            'A6',
            'A7',
        ]);
    });

    test('strips versions, quotes and empty entries', () => {
        expect(parseAccessionList(' "A1.2" ,, \'A2\'\n\nA3.10\n').accessions).toEqual(['A1', 'A2', 'A3']);
    });

    test('removes duplicates, also when they differ only by version, keeping first-seen order', () => {
        expect(parseAccessionList('B, A.1, B.2, A.3, C')).toEqual({
            accessions: ['B', 'A', 'C'],
            duplicatesRemoved: 2,
            truncatedFrom: undefined,
        });
    });

    test('caps the list and reports how many were given', () => {
        expect(parseAccessionList('A B C D', 2)).toEqual({
            accessions: ['A', 'B'],
            duplicatesRemoved: 0,
            truncatedFrom: 4,
        });
    });

    test('returns an empty list for blank input', () => {
        expect(parseAccessionList(' \n , ').accessions).toEqual([]);
    });
});

describe('accession match report', () => {
    test('lists accessions that are not in the results, in input order', () => {
        const report = buildAccessionMatchReport(['A', 'B', 'C', 'D'], ['D', 'A']);
        expect(report).toEqual({ requested: 4, found: 2, notFound: ['B', 'C'] });
        expect(formatAccessionMatchReport(report)).toBe('2 of 4 accessions found; 2 not found: B, C');
    });

    test('says only the count when everything was found', () => {
        expect(formatAccessionMatchReport(buildAccessionMatchReport(['A', 'B'], ['A', 'B']))).toBe(
            '2 of 2 accessions found',
        );
    });

    test('shortens a long not-found list', () => {
        const report = buildAccessionMatchReport(['A', 'B', 'C', 'D'], []);
        expect(formatAccessionMatchReport(report, 2)).toBe('0 of 4 accessions found; 4 not found: A, B and 2 more');
    });
});
