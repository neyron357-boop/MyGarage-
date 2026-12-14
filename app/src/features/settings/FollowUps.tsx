import { Button, Modal, Stack, Switch } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FOLLOW_IDS, followFils, followOn, followRule, type FollowId, type FollowSettings } from '../../domain/followUps';
import { formatAed } from '../../domain/money';
import type { Settings } from '../../domain/types';
import { saveFollowUps } from '../../services/followUps';
import { List, ListRow, MoneyInput, Section, undoToast } from '../../ui/components';
import { useAction, useLang } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';

/*
 * «Настройки → Оплата труда» — the services the parts bring by themselves (v1.74, domain/followUps.ts; the owner: «alignment… сумма
 * фиксированная, 100 дирхамов»; «диск скимминг… на каждый диск… 30»): each on or off, its price as prices are typed (the gas — the
 * history's unless the owner says one). A tap — its sheet; saved with «Отменить».
 */

export function FollowUpsSection({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const lang = useLang();
  const own = s.followUps ?? {};
  const [editing, setEditing] = useState<FollowId | null>(null);
  return (
    <Section title={t('follow.section')}>
      <List>
        {FOLLOW_IDS.map((id) => {
          const on = followOn(id, own);
          const fils = followFils(id, own);
          const price = fils === undefined ? t('follow.byHistory') : followRule(id).per === 'disc' ? t('follow.perDisc', { price: formatAed(fils, lang, false) }) : formatAed(fils, lang, false);
          return (
            <ListRow
              key={id}
              title={t(`follow.name.${id}`)}
              subtitle={t(`follow.when.${id}`)}
              right={
                <span className="follow-price" data-follow-row={id} data-off={on ? undefined : true}>
                  {on ? price : t('follow.off')}
                </span>
              }
              onClick={() => setEditing(id)}
            />
          );
        })}
      </List>
      <SheetFor value={editing}>{(id, o) => <FollowSheet id={id} own={own} opened={o} onClose={() => setEditing(null)} />}</SheetFor>
    </Section>
  );
}

function FollowSheet({ id, own, opened, onClose }: { id: FollowId; own: FollowSettings; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const rule = followRule(id);
  const name = t(`follow.name.${id}`);
  const [on, setOn] = useState(() => followOn(id, own));
  const [fils, setFils] = useState<number | undefined>(() => own[id]?.fils ?? rule.fils);
  const save = () =>
    run(async () => {
      const was = { ...own };
      const mine = { ...(on ? {} : { off: true as const }), ...(fils !== undefined && fils !== rule.fils ? { fils } : {}) };
      const next: FollowSettings = { ...own };
      delete next[id];
      if (Object.keys(mine).length) next[id] = mine;
      await saveFollowUps(next);
      onClose();
      undoToast(on ? t('follow.saved', { name }) : t('follow.turnedOff', { name }), t('common.undo'), () => void saveFollowUps(was));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={name}>
      <Stack gap="sm">
        <Switch checked={on} onChange={(e) => setOn(e.currentTarget.checked)} label={t('follow.auto')} data-follow-switch={id} />
        <MoneyInput label={rule.per === 'disc' ? t('follow.priceDisc') : t('follow.price')} value={fils} onChange={setFils} description={fils === undefined ? t('follow.byHistory') : undefined} />
        <Button size="md" onClick={save} data-follow-save={id}>
          {t('common.save')}
        </Button>
        {rule.fils !== undefined && own[id]?.fils !== undefined && (
          <Button variant="subtle" color="gray" onClick={() => setFils(rule.fils)}>
            {t('labourList.reset')} · {formatAed(rule.fils, lang, false)}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
