import { describe, expect, it } from 'vitest';
import { bakeSea, cellPoint, decodeSea, isSea, openSeaCells, seaSide, type SeaFile } from './sea';

// A 1 × 1 km box at about 55.255° N.
const BOX: [number, number, number, number] = [10.04, 55.255, 10.056, 55.264];
const MID = 55.2595;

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
    const sea = decodeSea(bakeSea([[[10.03, MID], [10.07, MID]]], BOX, 25))!;
    expect(sea).not.toBeNull();
    expect(isSea(sea, [10.048, 55.257])).toBe(true);
    expect(isSea(sea, [10.048, 55.262])).toBe(false);
    // Off the grid is land.
    expect(isSea(sea, [9.94, 55.257])).toBe(false);
  });

  it('finds no sea without coastline, nor when the coast leaves only land', () => {
    expect(bakeSea([], BOX, 25)).toBeNull();
    // Running west, the sea is north of the line, wholly outside the box.
    expect(bakeSea([[[10.07, 55.275], [10.03, 55.275]]], BOX, 25)).toBeNull();
  });

  it('keeps lake-like islands of land out of the sea', () => {
    // An island drawn anticlockwise (land on the left, inside) in open sea.
    const island = [
      [10.046, 55.258],
      [10.05, 55.258],
      [10.05, 55.261],
      [10.046, 55.261],
      [10.046, 55.258],
    ];
    const outer = [[10.03, 55.2545], [10.07, 55.2545]].reverse(); // sea north of a southern shore
    const sea = decodeSea(bakeSea([island, outer], BOX, 25))!;
    expect(isSea(sea, [10.048, 55.2595])).toBe(false);
    expect(isSea(sea, [10.042, 55.2595])).toBe(true);
  });

  it('decodes runs and finds open water away from the shore', () => {
    // 5 × 5 cells of 20 m: the west column is land, the rest sea.
    const file: SeaFile = { cellM: 20, origin: [10.04, 55.255], cols: 5, rows: 5, runs: [1, 4, 1, 4, 1, 4, 1, 4, 1, 4] };
    const sea = decodeSea(file)!;
    expect(sea.cells.reduce((t, v) => t + v, 0)).toBe(20);
    expect(isSea(sea, cellPoint(sea, 12))).toBe(true);
    expect(isSea(sea, cellPoint(sea, 10))).toBe(false);
    // Two cells from land and the edge: only the middle cell.
    expect(openSeaCells(sea, 40)).toEqual([12]);
    expect(decodeSea({ ...file, runs: [25] })).toBeNull();
  });
});
