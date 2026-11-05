import * as nifti from 'nifti-reader-js';
import { fromRows } from './math';
import { type Volume, createVolume } from './volume';

/** NIfTI datatype codes → typed array constructors. */
const TYPED: Record<number, (b: ArrayBuffer) => ArrayLike<number>> = {
  2: (b) => new Uint8Array(b),
  4: (b) => new Int16Array(b),
  8: (b) => new Int32Array(b),
  16: (b) => new Float32Array(b),
  64: (b) => new Float64Array(b),
  256: (b) => new Int8Array(b),
  512: (b) => new Uint16Array(b),
  768: (b) => new Uint32Array(b),
};

export interface LoadNiftiOptions {
  /** Label masks should skip intensity scaling and percentile windowing. */
  isLabelMap?: boolean;
}

/**
 * Load a .nii or .nii.gz from a URL into a Volume in RAS+ mm.
 * Uses the sform (or qform) affine from the header, so oblique / anisotropic
 * scans render with correct geometry. 4D files: first volume only.
 */
export async function loadNifti(url: string, opts: LoadNiftiOptions = {}): Promise<Volume> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  let buf: ArrayBuffer = await res.arrayBuffer();
  if (nifti.isCompressed(buf)) buf = nifti.decompress(buf) as ArrayBuffer;
  if (!nifti.isNIFTI(buf)) throw new Error(`${url} is not a NIfTI file`);

  const header = nifti.readHeader(buf);
  if (!header) throw new Error(`Could not read NIfTI header of ${url}`);
  if (!header.littleEndian) throw new Error('Big-endian NIfTI is not supported; re-save with nibabel.');

  const make = TYPED[header.datatypeCode];
  if (!make) throw new Error(`Unsupported NIfTI datatype ${header.datatypeCode}`);

  const nx = header.dims[1], ny = header.dims[2], nz = header.dims[3];
  const n = nx * ny * nz;
  const raw = make(nifti.readImage(header, buf));

  let data: ArrayLike<number> = raw;
  const slope = header.scl_slope, inter = header.scl_inter;
  if (!opts.isLabelMap && slope && (slope !== 1 || inter !== 0)) {
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = raw[i] * slope + inter;
    data = f;
  }

  const affine = fromRows(header.affine);
  return createVolume([nx, ny, nz], data, affine, { computeRange: !opts.isLabelMap });
}
