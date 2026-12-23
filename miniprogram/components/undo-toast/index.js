Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    message: {
      type: String,
      value: '',
    },
  },

  methods: {
    onUndoTap() {
      this.triggerEvent('undo');
    },
    onDismissTap() {
      this.triggerEvent('dismiss');
    },
  },
});
