import { Menu } from '@mantine/core';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { waitingIn, type JobStatus } from '../../domain/jobStatus';
import { PersonAvatar } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLongPress } from '../../ui/longPress';

/*
 * «Список в заголовке» (v1.145, the owner's choice №10, option 2): on a phone the board's title is the list it shows — its name and how
 * many — and a tap opens all of them: whose move it is, each with what waits in it («сказать цену 4 · нужна цена 3», what is overdue in
 * red), then the customers with two jobs or more. The two rows of chips under the search are gone: the cars start right under it.
 * Held — «Вид» (as a chip was).
 */
export interface BoardList {
  key: string;
  name: string;
  count?: number;
  /** Its jobs' statuses: what waits in it is said under its name. */
  jobs?: JobStatus[];
  /** A customer's list. */
  person?: { company: boolean };
}

/** «Сказать цену» in the middle of a line — its first letter small. */
const small = (s: string) => s.charAt(0).toLocaleLowerCase() + s.slice(1);

function Waiting({ jobs }: { jobs: JobStatus[] }) {
  const { t } = useTranslation();
  const late = jobs.filter((j) => j.late).length;
  const parts = waitingIn(jobs);
  if (!late && !parts.length) return null;
  return (
    <span className="board-list-sub tnum">
      <span>
        {late > 0 && <span data-late>{t('board.lateN', { n: late })}</span>}
        {parts.map((p) => (
          <span key={p.hold ?? p.kind} data-part>{`${small(t(p.hold ? `status.hold.${p.hold}` : `status.kind.${p.kind}`))} ${p.n}`}</span>
        ))}
      </span>
    </span>
  );
}

function Rows({ lists, now, onPick }: { lists: BoardList[]; now: string; onPick: (key: string) => void }) {
  return (
    <>
      {lists.map((x) => (
        <Menu.Item
          key={x.key}
          className="board-list"
          leftSection={x.person ? <PersonAvatar name={x.name} company={x.person.company} size={40} /> : undefined}
          rightSection={
            <span className="board-list-end">
              {x.count !== undefined && <span className="tnum">{x.count}</span>}
              {x.key === now && <IconCheck size={20} stroke={2.4} aria-hidden />}
            </span>
          }
          aria-current={x.key === now || undefined}
          onClick={() => (haptic('selection'), onPick(x.key))}
          data-board-list={x.key}
        >
          <span className="board-list-name">{x.name}</span>
          {x.jobs && <Waiting jobs={x.jobs} />}
        </Menu.Item>
      ))}
    </>
  );
}

/** The board's title on a phone: the open list, and the menu of them all. */
export function BoardLists({ lists, now, onPick, onHold }: { lists: BoardList[]; now: string; onPick: (key: string) => void; /** Held: «Вид». */ onHold: () => void }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const hold = useLongPress(onHold);
  const open = lists.find((x) => x.key === now) ?? lists[0];
  return (
    <Menu
      opened={opened}
      onChange={(o) => !(o && hold.consumeClick()) && setOpened(o)}
      position="bottom-start"
      offset={6}
      radius={22}
      withOverlay
      overlayProps={{ backgroundOpacity: 0.16, blur: 0 }}
      transitionProps={{ transition: 'pop-top-left' }}
      classNames={{ dropdown: 'board-lists-menu' }}
    >
      <Menu.Target>
        <button type="button" className="board-lists" aria-label={[t('board.lists'), open.name, open.count].filter((x) => x !== undefined).join(' · ')} {...hold.handlers} data-board-lists={open.key}>
          <span className="board-lists-name">{open.name}</span>
          {open.count !== undefined && <span className="board-lists-n tnum">{open.count}</span>}
          <IconChevronDown size={20} stroke={2.4} aria-hidden />
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Rows lists={lists} now={now} onPick={onPick} />
      </Menu.Dropdown>
    </Menu>
  );
}
