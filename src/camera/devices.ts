export type CameraSource = 'phone' | 'webcam';
export type CameraFacing = 'front' | 'rear' | 'external';

export interface CameraDevice {
  deviceId: string;
  label: string;
  source: CameraSource;
  facing: CameraFacing;
}

const REAR_PATTERN = /\b(back|rear|environment|world)\b/i;
const MOBILE_AGENT = /android|iphone|ipad|ipod|mobile/i;

export function isMobileAgent(userAgent: string = navigator.userAgent): boolean {
  return MOBILE_AGENT.test(userAgent);
}

/**
 * Classifies a video input. On a phone the built-in cameras report facing
 * information in their labels; on any other platform the camera is treated as
 * a webcam (built-in or USB).
 */
export function classifyDevice(
  device: Pick<MediaDeviceInfo, 'deviceId' | 'label'>,
  mobile: boolean = isMobileAgent(),
): CameraDevice {
  const label = device.label || 'Camera';
  if (mobile) {
    if (REAR_PATTERN.test(label)) {
      return { deviceId: device.deviceId, label, source: 'phone', facing: 'rear' };
    }
    return { deviceId: device.deviceId, label, source: 'phone', facing: 'front' };
  }
  return { deviceId: device.deviceId, label, source: 'webcam', facing: 'external' };
}

export async function listCameras(): Promise<CameraDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  const mobile = isMobileAgent();
  return all.filter((d) => d.kind === 'videoinput').map((d) => classifyDevice(d, mobile));
}

/** Preferred camera: front camera on a phone, otherwise the first device listed. */
export function pickDefaultCamera(devices: readonly CameraDevice[]): CameraDevice | undefined {
  return devices.find((d) => d.facing === 'front') ?? devices[0];
}
