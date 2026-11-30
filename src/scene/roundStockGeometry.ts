// Geometry shared by every pass that reasons about round stock (dowel / turned parts), in
// part-local millimetres. The stock is r <= D/2 over the finished axial extent; a square end cut
// moves that datum rather than acting as an obstacle, a bore is a cylinder, and a notch is a
// radial half-space intersected with an axial slab. Keeping one copy lets the intersection and
// web passes agree on what the exporter actually removes.
import type {
  ManufacturingOperationReference,
  ManufacturingRoundStock,
} from './manufacturingPart'
import type { DowelBoreAxial, DowelBoreTransverse, DowelCut, Vec3 } from './types'

export const DEG2RAD = Math.PI / 180

export interface AxialBore {
  kind: 'bore-axial'
  cut: DowelBoreAxial
  radius: number
  axialLo: number
  axialHi: number
  end: '+Z' | '-Z'
  diameter: number // recorded, unclipped: the identity a same-end repeat is judged on
  depth: number // recorded, unclipped
}

export interface TransverseBore {
  kind: 'bore-transverse'
  cut: DowelBoreTransverse
  radius: number
  position: number // z along the stock
  azimuth: number // radians
  surface: number // stock radius the bore enters from
  height: number // radial depth actually removed, clipped at the stock diameter
}

export type Bore = AxialBore | TransverseBore

// A square end cut shortens the stock; several on one end get the innermost offset. An extent that
// is empty or reversed is a stock problem the per-cut checks cannot express, so the part is skipped.
export function finishedExtentOf(part: ManufacturingRoundStock): { lo: number; hi: number } | null {
  let plus = 0
  let minus = 0
  for (const cut of part.cuts) {
    if (cut.kind !== 'end' || cut.angle !== 0 || !(cut.offset > 0)) continue
    if (cut.end === '+Z') plus = Math.max(plus, cut.offset)
    // `DowelEndCut.end` is exactly '+Z' | '-Z'; anything else would be a malformed record.
    else minus = Math.max(minus, cut.offset)
  }
  const hi = part.length - plus
  return hi > minus ? { lo: minus, hi } : null
}

export function axialBoreOf(cut: DowelBoreAxial, extent: { lo: number; hi: number }): AxialBore {
  const height = Math.min(cut.depth, extent.hi - extent.lo)
  return {
    kind: 'bore-axial',
    cut,
    radius: cut.diameter / 2,
    axialLo: cut.end === '+Z' ? extent.hi - height : extent.lo,
    axialHi: cut.end === '+Z' ? extent.hi : extent.lo + height,
    end: cut.end,
    diameter: cut.diameter,
    depth: cut.depth,
  }
}

export function transverseBoreOf(cut: DowelBoreTransverse, stockRadius: number): TransverseBore {
  return {
    kind: 'bore-transverse',
    cut,
    radius: cut.diameter / 2,
    position: cut.position,
    azimuth: cut.azimuth * DEG2RAD,
    surface: stockRadius,
    height: Math.min(cut.depth, 2 * stockRadius),
  }
}

export interface CylinderVolume {
  base: Vec3
  axis: Vec3 // unit vector along the finite segment
  height: number
  radius: number
}

// The nominal removed volume of a bore as a finite cylinder. Axial bores run along z from the
// finished cap; transverse bores run radially inward from the stock surface.
export function cylinderOfBore(bore: Bore): CylinderVolume {
  if (bore.kind === 'bore-axial')
    return {
      base: { x: 0, y: 0, z: bore.axialLo },
      axis: { x: 0, y: 0, z: 1 },
      height: bore.axialHi - bore.axialLo,
      radius: bore.radius,
    }
  const cos = Math.cos(bore.azimuth)
  const sin = Math.sin(bore.azimuth)
  return {
    base: { x: bore.surface * cos, y: bore.surface * sin, z: bore.position },
    axis: { x: -cos, y: -sin, z: 0 },
    height: bore.height,
    radius: bore.radius,
  }
}

// The radial segment each transverse bore removes, from the surface to its capped inner end.
export function transverseSegment(bore: TransverseBore): [Vec3, Vec3] {
  const cos = Math.cos(bore.azimuth)
  const sin = Math.sin(bore.azimuth)
  return [
    { x: bore.surface * cos, y: bore.surface * sin, z: bore.position },
    {
      x: (bore.surface - bore.height) * cos,
      y: (bore.surface - bore.height) * sin,
      z: bore.position,
    },
  ]
}

// The range of a linear function n·P over a finite cylinder: the segment's end values, widened by
// the disc's reach perpendicular to n. Exact, and the spec's slab predicate.
export function linearRange(cylinder: CylinderVolume, n: Vec3): [number, number] {
  const atBase = n.x * cylinder.base.x + n.y * cylinder.base.y + n.z * cylinder.base.z
  const tip = {
    x: cylinder.base.x + cylinder.axis.x * cylinder.height,
    y: cylinder.base.y + cylinder.axis.y * cylinder.height,
    z: cylinder.base.z + cylinder.axis.z * cylinder.height,
  }
  const atTip = n.x * tip.x + n.y * tip.y + n.z * tip.z
  const along = Math.abs(n.x * cylinder.axis.x + n.y * cylinder.axis.y + n.z * cylinder.axis.z)
  const spread = cylinder.radius * Math.sqrt(Math.max(1 - along * along, 0))
  return [Math.min(atBase, atTip) - spread, Math.max(atBase, atTip) + spread]
}

export const isBoreCut = (cut: { kind: string }): boolean =>
  cut.kind === 'bore-axial' || cut.kind === 'bore-transverse'

// Round-stock cuts carry no component or joint provenance, but the finding shape is shared with
// boards, so every finding still has a stable operation identity.
export function operationOf(cut: DowelCut): ManufacturingOperationReference {
  return {
    id: cut.id,
    label: cut.label,
    kind: cut.kind,
    sourceComponentId: null,
    sourceJointId: null,
  }
}
