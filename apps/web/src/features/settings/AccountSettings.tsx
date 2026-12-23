import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { Icon } from '@/components/Icon';
import { useEffect, useState } from 'react';
import type { Account } from '@ba/contracts';
import { Users as faUsers } from 'lucide-react';
import { Button, Notice, Empty } from '@/components/ui';
import { useConfirmation } from '@/components/Confirmation';
import { Item, ItemContent, ItemTitle, ItemActions } from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingStatus } from '@/components/LoadingState';
import { SettingsSection, PreferenceSwitch } from './SettingsSection';
export function AccountSettings() {
  const { api } = useApp();
  const { t } = useI18n();
  const confirm = useConfirmation();
  const [accounts, setAccounts] = useState<Account[]>([]),
    [accountsLoading, setAccountsLoading] = useState(true),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void api
      .invoke('accounts.list', null)
      .then((value) => {
        if (active) setAccounts(value);
      })
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setAccountsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api]);
  return (
    <>
      <SettingsSection title={t('settingsAccounts')} id="account-encounters">
        <PreferenceSwitch name="multiAccountBond" />
      </SettingsSection>
      <SettingsSection id="account-list-title" title={t('recognizedAccounts')}>
        <div aria-busy={accountsLoading}>
          {error && <Notice error>{error}</Notice>}
          {accountsLoading ? (
            <>
              <LoadingStatus />
              <div
                className="account-list flex flex-col divide-y divide-foreground/8"
                aria-hidden="true"
              >
                <Item className="border-0 px-(--card-text-inset) py-3.5">
                  <ItemContent className="min-w-0">
                    <ItemTitle>
                      <Skeleton className="h-lh w-32 max-w-full" />
                    </ItemTitle>
                    <Skeleton className="h-lh w-48 max-w-full text-[0.8125rem]" />
                  </ItemContent>
                  <ItemActions>
                    <Skeleton className="h-8 w-16" />
                  </ItemActions>
                </Item>
              </div>
            </>
          ) : accounts.length === 0 ? (
            <Empty
              icon={<Icon icon={faUsers} size={26} aria-hidden="true" />}
              description={t('accountsEmptyHint')}
            >
              {t('accountsEmpty')}
            </Empty>
          ) : (
            <ul className="account-list divide-y divide-foreground/8">
              {accounts.map((account) => (
                <li key={account.id}>
                  <Item className="border-0 px-(--card-text-inset) py-3.5">
                    <ItemContent className="min-w-0">
                      <ItemTitle className="wrap-anywhere">{account.name}</ItemTitle>
                      <p className="text-[0.8125rem] text-muted-foreground">
                        #{account.id} · {t('accountMatches', { count: account.matchCount })}
                      </p>
                    </ItemContent>
                    <ItemActions>
                      <Button
                        variant="destructive"
                        onClick={async () => {
                          if (
                            !(await confirm({
                              title: t('confirmation.deleteAccount'),
                              description: t('confirmation.deleteAccountHint'),
                              detail: `${account.name} · #${account.id}`,
                              confirmLabel: t('delete'),
                            }))
                          )
                            return;
                          void api
                            .invoke('accounts.delete', { id: account.id })
                            .then(() => api.invoke('accounts.list', null))
                            .then(setAccounts)
                            .catch((e) => setError(String(e)));
                        }}
                      >
                        {t('delete')}
                      </Button>
                    </ItemActions>
                  </Item>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsSection>
    </>
  );
}
