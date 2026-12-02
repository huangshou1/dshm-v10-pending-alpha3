window.__ModuleLoader__.load({
  id: '@deepseek-ai/dsh-client-ui-layout',
  factory() {
    return {
      name: 'dshm-v10-pending-alpha3-required-proxy',
      inject: ['dshm_v10_missing_service'],
      apply() {
        throw new Error('unreachable: the missing inject must keep this entry pending')
      },
    }
  },
})
