import { useId } from 'react';
import { FolderOpen, Info } from 'lucide-react';
import { RECORDING_RETIREMENT_VERSION } from '@ba/contracts';
import { useApp } from '@/app/state';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/hooks/useI18n';

export function RecordingRetirementNotice() {
  const { recordingRetired, api, access, notify } = useApp();
  const { t } = useI18n();
  const title = useId();
  return (
    <Alert role="note" aria-labelledby={title} className="col-span-full">
      <Info aria-hidden="true" />
      <AlertTitle id={title}>
        {t(recordingRetired ? 'recordingRetired' : 'recordingDeprecation', {
          version: RECORDING_RETIREMENT_VERSION,
        })}
      </AlertTitle>
      <AlertDescription>
        {t(recordingRetired ? 'recordingRetiredFiles' : 'recordingDeprecationFiles')}
        {recordingRetired && access.method('replays.open') && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-fit"
            onClick={() =>
              void api.invoke('replays.open', null).catch((e) => notify(String(e), true))
            }
          >
            <FolderOpen data-icon="inline-start" />
            {t('folder')}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
