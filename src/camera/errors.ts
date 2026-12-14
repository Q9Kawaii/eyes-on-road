export type CameraErrorKind =
  | 'PermissionDenied'
  | 'NotFound'
  | 'InUse'
  | 'Overconstrained'
  | 'InsecureContext'
  | 'Unsupported'
  | 'Unknown';

const MESSAGES: Record<CameraErrorKind, string> = {
  PermissionDenied: 'Camera access was denied. Allow camera access in the browser settings and try again.',
  NotFound: 'No camera was found. Connect a camera and try again.',
  InUse: 'The camera is in use by another application or could not be started.',
  Overconstrained: 'The camera does not support the requested video settings.',
  InsecureContext: 'Camera access requires a secure (HTTPS) connection.',
  Unsupported: 'This browser does not support camera access.',
  Unknown: 'The camera could not be opened.',
};

export class CameraError extends Error {
  readonly kind: CameraErrorKind;

  constructor(kind: CameraErrorKind, cause?: unknown) {
    super(MESSAGES[kind]);
    this.name = 'CameraError';
    this.kind = kind;
    if (cause !== undefined) this.cause = cause;
  }
}

/** Maps a getUserMedia failure to a typed CameraError. */
export function mapCameraError(error: unknown): CameraError {
  if (error instanceof CameraError) return error;
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return new CameraError('PermissionDenied', error);
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return new CameraError('NotFound', error);
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return new CameraError('InUse', error);
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return new CameraError('Overconstrained', error);
    default:
      return new CameraError('Unknown', error);
  }
}
