import { toast } from '../ui/toast.js';
import { allowSharedRoute, sharedWorkspace } from '../core/shared-workspace.js';

const viewing = new Set(
  (
    'closeDrawer toggleDrawerFull openTask openSub closeSub expandRow clearSel selRow selAll closeModal closeModalBg cancelComposer ' +
    'calNav tlToday toggleGroup setViewMode setSort setSortDir setGroup sortBy toggleCol toggleCol2 resetCols colCollapse ' +
    'addFilter fEdit fToggleVal rmFilter clearFilters clearProjFilters reload openMnav closeMnav skipToContent'
  ).split(' '),
);
const editing = new Set(
  (
    'newTask editTask submitTask toggleDone dupTask archiveTask delTask startComposer commitComposer commitTitle commitCell commitDrawerTitle ' +
    'editTitle editCell toggleSub rmSub addSub formAddSub formRmSub postComment delComment pickMention insertAt ' +
    'popPick popToggleLabel popToggleDep popMonth ctxStatus ctxAssign ctxPrio ctxMove ctxBtn confirmOk bulkSet bulkDelete colDoneAll ' +
    'colArchive colSortPrio sectionChange amountChange draft form formMore promptSubmit confirmText'
  ).split(' '),
);
const viewingInputs = new Set('popQ tlGroup viewQ fField fOp'.split(' '));
const safeSets = new Set('drawerTab calMode tlZoom openTaskTab myView'.split(' '));
const safePops = new Set('status priority assignee labels date deps estimate subassignee'.split(' '));
const personalView = new Set('fold expand open moreSub close'.split(' '));
const personalEdit = new Set('check child removeSub eventForm eventRemove dueAdd'.split(' '));

export function sharedActionAllowed(name, el, kind = 'action') {
  if (!sharedWorkspace.active) return true;
  const d = el?.dataset || {};
  if (kind === 'personal') return personalView.has(name) || (sharedWorkspace.editable && personalEdit.has(name));
  if (kind === 'change') return viewingInputs.has(name) || (sharedWorkspace.editable && editing.has(name));
  if (kind === 'direct') return sharedWorkspace.editable && editing.has(name);
  if (name === 'go') return allowSharedRoute(d.r, { id: d.id, tab: d.tab });
  if (name === 'openProject') return allowSharedRoute('project', { id: d.id });
  if (name === 'set') return safeSets.has(d.k);
  if (name === 'pop') return sharedWorkspace.editable && safePops.has(d.pop);
  return viewing.has(name) || (sharedWorkspace.editable && editing.has(name));
}

export function warnSharedAction() {
  toast(
    sharedWorkspace.editable
      ? 'This action is not available in shared projects. Leave the project to use local workspace controls.'
      : 'This shared project is currently read-only.',
    { kind: 'err', ms: 2400 },
  );
}

function stop(e, announce = false) {
  e.preventDefault();
  e.stopImmediatePropagation();
  if (announce) warnSharedAction();
}

export function installSharedGuards() {
  const selectors = [
    ['click', '[data-a],[data-x]', null],
    ['dblclick', '[data-dbl]', 'direct'],
    ['beforeinput', '[data-in],[data-change],[data-blur]', 'change'],
    ['input', '[data-in],[data-change],[data-blur]', 'change'],
    ['change', '[data-in],[data-change],[data-blur]', 'change'],
    ['focusout', '[data-blur]', 'direct'],
    ['submit', 'form[data-submit]', 'action'],
  ];
  for (const [event, selector, kind] of selectors) {
    document.addEventListener(
      event,
      e => {
        if (!sharedWorkspace.active) return;
        const el = e.target.closest?.(selector);
        if (!el || e.target.closest?.('[data-shared-act]')) return;
        const d = el.dataset;
        let type = kind;
        let name;
        if (event === 'click') {
          type = d.x ? 'personal' : 'action';
          name = d.x || d.a;
        } else if (event === 'dblclick') name = d.dbl;
        else if (event === 'focusout') name = d.blur;
        else if (event === 'submit') name = d.submit;
        else name = d.in || d.change || d.blur;
        if (name && !sharedActionAllowed(name, el, type)) stop(e, ['click', 'dblclick', 'submit'].includes(event));
      },
      true,
    );
  }
  document.addEventListener(
    'contextmenu',
    e => {
      if (sharedWorkspace.active && !sharedWorkspace.editable && e.target.closest?.('[data-ctx]')) stop(e);
    },
    true,
  );
  for (const name of ['dragstart', 'drop']) {
    document.addEventListener(
      name,
      e => {
        if (!sharedWorkspace.active) return;
        if (!sharedWorkspace.editable || e.target.closest?.('[data-drag-proj]') || e.dataTransfer?.types?.includes('Files')) stop(e);
      },
      true,
    );
  }
}
