import { BATRACE_ORIGIN, type SearchPlayer } from '@ba/contracts';
import { useApp } from '../../app/state';
import { Button, Menu } from '../../components/ui';
import { useI18n } from '../../hooks/useI18n';
import { useCopyText } from '../../hooks/useCopyText';
export function PlayerActions({ player }: { player: SearchPlayer }) {
  const { api, access, openModal, notify } = useApp(),
    { t } = useI18n();
  const copyText = useCopyText();
  return (
    <Menu label={`${t('actions')}: ${player.name}`}>
      <Button onClick={() => openModal({ type: 'profile', id: player.id, name: player.name })}>
        {t('investigate')}
      </Button>
      <Button
        disabled={!access.method('external.open')}
        onClick={() => {
          void api
            .invoke('external.open', { url: `${BATRACE_ORIGIN}/player/${player.id}` })
            .catch((e) => notify(String(e), true));
        }}
      >
        {t('openBatrace')}
      </Button>
      <Button onClick={() => void copyText(`${player.name} ${player.id}`)}>{t('copy')}</Button>
    </Menu>
  );
}
