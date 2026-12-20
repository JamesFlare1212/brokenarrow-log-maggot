import pkg from '../../package.json' with { type: 'json' };
import { isRecordingRetired } from '../../packages/contracts/src/recording';

export const recordingsRetired = isRecordingRetired(pkg.version);
