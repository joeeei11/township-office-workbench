const { formatShortDate } = require('../../utils/date');

const TYPE_META = {
  supervision: { label: '重点督办', cls: 'task-card__tag--supervision' },
  routine: { label: '常规工作', cls: 'task-card__tag--routine' },
  adhoc: { label: '临时任务', cls: 'task-card__tag--adhoc' },
};

const STATUS_META = {
  normal: { label: '正常推进', cls: 'task-card__status--normal' },
  needs_coordination: { label: '需协调', cls: 'task-card__status--warn' },
  delayed: { label: '进度滞后', cls: 'task-card__status--warn' },
  pending_review: { label: '待验收', cls: 'task-card__status--review' },
  completed: { label: '已办结', cls: 'task-card__status--done' },
};

Component({
  properties: {
    task: {
      type: Object,
      value: {},
    },
    showType: {
      type: Boolean,
      value: true,
    },
    compact: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    typeLabel: '任务',
    typeClass: 'task-card__tag--adhoc',
    statusLabel: '正常推进',
    statusClass: 'task-card__status--normal',
    dueLabel: '未设定',
    isCompleted: false,
  },

  observers: {
    task(t) {
      if (!t || !t.id) return;
      const typeInfo = TYPE_META[t.taskType] || TYPE_META.adhoc;
      const statusInfo = STATUS_META[t.status] || STATUS_META.normal;
      this.setData({
        typeLabel: typeInfo.label,
        typeClass: typeInfo.cls,
        statusLabel: statusInfo.label,
        statusClass: statusInfo.cls,
        dueLabel: t.dueDate ? formatShortDate(t.dueDate) : '未设定',
        isCompleted: t.status === 'completed',
      });
    },
  },

  methods: {
    onToggleTap() {
      const task = this.data.task;
      if (!task || !task.id) return;
      this.triggerEvent('toggle', { task });
    },

    onCardTap() {
      const task = this.data.task;
      if (!task || !task.id) return;
      this.triggerEvent('select', { task });
    },
  },
});
