import { Platform } from 'react-native';

export async function readPickedPdfBytes(asset: {
  uri: string;
  file?: File;
}): Promise<Uint8Array> {
  if (Platform.OS === 'web' && asset.file) {
    const buf = await asset.file.arrayBuffer();
    return new Uint8Array(buf);
  }

  // Works on iOS, Android, and Web URI fetches
  const response = await fetch(asset.uri);
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}
