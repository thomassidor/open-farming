import { describe, expect, it } from 'vitest';
import { bakeSea, cellPoint, decodeSea, isSea, openSeaCells, seaSide, type SeaFile } from './sea';

// A 1 × 1 km box at about 55.7° N.
const BOX: [number, number, number, number] = [12, 55.7, 12.016, 55.709];
const MID = 55.7045;

describe('sea mask', () => {
  it('puts the sea on the right of the coastline', () => {
    // Running east, land on the left (north), sea on the right (south).
    expect(seaSide([[[0, 0], [100, 0]]], [50, -10])).toBe(true);
    expect(seaSide([[[0, 0], [100, 0]]], [50, 10])).toBe(false);
    // Beyond a corner, both segments have a say: a bay's outside corner.
    const corner = [[[0, 0], [100, 0], [100, -100]]] as [number, number][][];
    expect(seaSide(corner, [120, 20])).toBe(false);
    expect(seaSide(corner, [80, -20])).toBe(true);
  });

  it('bakes a straight coast into land north and sea south', () => {
    const sea = decodeSea(bakeSea([[[11.99, MID], [12.03, MID]]], BOX, 25))!;
    expect(sea).not.toBeNull();
    expect(isSea(sea, [12.008, 55.702])).toBe(true);
    expect(isSea(sea, [12.008, 55.707])).toBe(false);
    // Off the grid is land.
    expect(isSea(sea, [11.9, 55.702])).toBe(false);
  });

  it('finds no sea without coastline, nor when the coast leaves only land', () => {
    expect(bakeSea([], BOX, 25)).toBeNull();
    // Running west, the sea is north of the line, wholly outside the box.
    expect(bakeSea([[[12.03, 55.72], [11.99, 55.72]]], BOX, 25)).toBeNull();
  });

  it('keeps lake-like islands of land out of the sea', () => {
    // An island drawn anticlockwise (land on the left, inside) in open sea.
    const island = [
      [12.006, 55.703],
      [12.01, 55.703],
      [12.01, 55.706],
      [12.006, 55.706],
      [12.006, 55.703],
    ];
    const outer = [[11.99, 55.6995], [12.03, 55.6995]].reverse(); // sea north of a southern shore
    const sea = decodeSea(bakeSea([island, outer], BOX, 25))!;
    expect(isSea(sea, [12.008, 55.7045])).toBe(false);
    expect(isSea(sea, [12.002, 55.7045])).toBe(true);
  });

  it('decodes runs and finds open water away from the shore', () => {
    // 5 × 5 cells of 20 m: the west column is land, the rest sea.
    const file: SeaFile = { cellM: 20, origin: [12, 55.7], cols: 5, rows: 5, runs: [1, 4, 1, 4, 1, 4, 1, 4, 1, 4] };
    const sea = decodeSea(file)!;
    expect(sea.cells.reduce((t, v) => t + v, 0)).toBe(20);
    expect(isSea(sea, cellPoint(sea, 12))).toBe(true);
    expect(isSea(sea, cellPoint(sea, 10))).toBe(false);
    // Two cells from land and the edge: only the middle cell.
    expect(openSeaCells(sea, 40)).toEqual([12]);
    expect(decodeSea({ ...file, runs: [25] })).toBeNull();
  });
});
