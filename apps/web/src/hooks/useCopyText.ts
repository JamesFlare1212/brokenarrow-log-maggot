import { errorMessage } from '@ba/shared';
import { useApp } from '../app/state';
import { useI18n } from './useI18n';

export function useCopyText() {
  const { notify } = useApp();
  const { t } = useI18n();
  return async (text: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error(t('clipboardUnavailable'));
      await navigator.clipboard.writeText(text);
      notify(t('copied'));
    } catch (error) {
      notify(errorMessage(error), true);
    }
  };
}
