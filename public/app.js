const BASE_TITLE = 'DmCare Inbox — รวมแชท LINE (a1–a5) & Facebook (b1–b5)';

const state = {
  clientId: (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  brandName: 'DmCare',
  isProduction: false,
  dbEngine: 'sqlite',
  storageProvider: 'local-disk',
  workspace: null,
  workspaces: [],
  editingWorkspaceId: null,
  channels: [],
  workspaceChannels: [],
  onlineAgentIds: new Set(),
  assignShopsTargetId: null,
  assignShopsScope: 'selected',
  agents: [],
  roles: [],
  editingRoleId: null,
  departments: [],
  editingDepartmentId: null,
  quickReplies: [],
  customStickers: [],
  campaigns: [],
  teamAnnouncements: [],
  teamTasks: [],
  teamBoardTab: 'tasks',
  teamTaskFilter: 'active',
  taskAssignMode: 'all',
  pendingTaskAttachments: [],
  pendingAnnAttachments: [],
  editingAnnouncementId: null,
  geminiEnabled: false,
  soidaoEnabled: false,
  soidaoBaseUrl: '',
  soidaoTab: 'lookup',
  soidaoQueueStatus: 'PENDING',
  soidaoLastLookup: '',
  pendingSlipChecks: 0,
  slipQueueStatus: 'pending',
  slipQueueSearch: '',
  submitSlipContext: null,
  lightboxUrl: '',
  lightboxZoom: 1,
  lightboxRotate: 0,
  bulkSelectMode: false,
  bulkSelectedIds: new Set(),
  bulkLastClickedIdx: -1,
  liveDeliveryEnabled: false,
  publicBaseUrl: '',
  currentUser: null,
  editingAgentId: null,
  editingChannelId: null,
  manageChFilterPlatform: 'all',
  manageChSearch: '',
  agTeamFilter: 'all',
  agSearch: '',
  collapsedAgentTeams: new Set(),
  roleMatrixDraft: {}, // { [roleId]: { [permKey]: boolean } }
  agentPermOverridesDraft: {}, // { [permKey]: true | false | null }
  sseSource: null,
  presence: {}, // { [conversationId]: [{ clientId, agentId, agentName, isTyping }] }
  conversations: [],
  activeConversationId: null,
  activeConversation: null,
  activeMessages: [],
  activeSubmissions: [],
  selectedEvidenceUrls: new Set(),
  simImageUrls: [],
  pendingImages: [], // [{ url, filename }] up to 5 images at once
  pendingQueuedBubbles: [], // [{ text, mediaUrl }] queued before current composer input
  pendingQuickButtons: [], // ['🎁 รับ 20 เครดิต', ...]
  qrModalImage: null, // { url, filename }
  qrModalExtraBubbles: [], // [{ text, mediaUrl }]
  editingQrId: null, // null = create mode, string = edit mode
  slashMatches: [],
  slashSelectedIndex: 0,
  soundEnabled: localStorage.getItem('omnichat_sound') !== 'off',
  filter: {
    platform: 'all',
    channelId: 'all',
    box: 'unreplied',
    q: '',
  },
  counts: {
    unreplied: 0,
    pending: 0,
    replied: 0,
    resolved: 0,
    all: 0,
  },
  currentAgentId: 'agent_1',
};

const timeFormatter = new Intl.DateTimeFormat('th-TH', {
  hour: '2-digit',
  minute: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('th-TH', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const els = {
  loginScreen: document.getElementById('loginScreen'),
  loginForm: document.getElementById('loginForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  loginErrorBox: document.getElementById('loginErrorBox'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  loginTotpForm: document.getElementById('loginTotpForm'),
  loginTotpHint: document.getElementById('loginTotpHint'),
  loginTotpCode: document.getElementById('loginTotpCode'),
  loginTotpErrorBox: document.getElementById('loginTotpErrorBox'),
  loginTotpSubmitBtn: document.getElementById('loginTotpSubmitBtn'),
  loginTotpBackBtn: document.getElementById('loginTotpBackBtn'),
  loginDemoBox: document.getElementById('loginDemoBox'),
  forcePwScreen: document.getElementById('forcePwScreen'),
  forcePwSteps: document.getElementById('forcePwSteps'),
  forcePwSubtitle: document.getElementById('forcePwSubtitle'),
  forcePwForm: document.getElementById('forcePwForm'),
  forceCurPw: document.getElementById('forceCurPw'),
  forceNewPw: document.getElementById('forceNewPw'),
  forceConfirmPw: document.getElementById('forceConfirmPw'),
  forcePwErrorBox: document.getElementById('forcePwErrorBox'),
  forcePwSubmitBtn: document.getElementById('forcePwSubmitBtn'),
  forcePwLogoutBtn: document.getElementById('forcePwLogoutBtn'),
  force2faScreen: document.getElementById('force2faScreen'),
  force2faSubtitle: document.getElementById('force2faSubtitle'),
  force2faSetupStage: document.getElementById('force2faSetupStage'),
  force2faRecoveryStage: document.getElementById('force2faRecoveryStage'),
  force2faQrWrap: document.getElementById('force2faQrWrap'),
  force2faSecretText: document.getElementById('force2faSecretText'),
  force2faCopySecretBtn: document.getElementById('force2faCopySecretBtn'),
  force2faRefreshQrBtn: document.getElementById('force2faRefreshQrBtn'),
  force2faForm: document.getElementById('force2faForm'),
  force2faCodeInput: document.getElementById('force2faCodeInput'),
  force2faErrorBox: document.getElementById('force2faErrorBox'),
  force2faSubmitBtn: document.getElementById('force2faSubmitBtn'),
  force2faLogoutBtn: document.getElementById('force2faLogoutBtn'),
  force2faRecoveryGrid: document.getElementById('force2faRecoveryGrid'),
  force2faCopyRecoveryBtn: document.getElementById('force2faCopyRecoveryBtn'),
  force2faFinishBtn: document.getElementById('force2faFinishBtn'),
  supportModeBanner: document.getElementById('supportModeBanner'),
  supportModeText: document.getElementById('supportModeText'),
  exitSupportModeBtn: document.getElementById('exitSupportModeBtn'),
  openSimulatorBtn: document.getElementById('openSimulatorBtn'),
  chatEmptyHint: document.getElementById('chatEmptyHint'),
  appShell: document.getElementById('appShell'),
  sidebarBrand: document.getElementById('sidebarBrand'),
  sidebarToggleBtn: document.getElementById('sidebarToggleBtn'),
  sseStatus: document.getElementById('sseStatus'),
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  totalUnreadBadge: document.getElementById('totalUnreadBadge'),
  lineUnreadBadge: document.getElementById('lineUnreadBadge'),
  fbUnreadBadge: document.getElementById('fbUnreadBadge'),
  toggleLineGroupBtn: document.getElementById('toggleLineGroupBtn'),
  toggleFbGroupBtn: document.getElementById('toggleFbGroupBtn'),
  lineGroupBody: document.getElementById('lineGroupBody'),
  fbGroupBody: document.getElementById('fbGroupBody'),
  settingsMenuGroup: document.getElementById('settingsMenuGroup'),
  toggleSettingsGroupBtn: document.getElementById('toggleSettingsGroupBtn'),
  settingsGroupBody: document.getElementById('settingsGroupBody'),
  lineChannelCount: document.getElementById('lineChannelCount'),
  fbChannelCount: document.getElementById('fbChannelCount'),
  lineGroupUnreadBadge: document.getElementById('lineGroupUnreadBadge'),
  fbGroupUnreadBadge: document.getElementById('fbGroupUnreadBadge'),
  miniTotalDot: document.getElementById('miniTotalDot'),
  miniLineDot: document.getElementById('miniLineDot'),
  miniFbDot: document.getElementById('miniFbDot'),
  miniTeamBoardBtn: document.getElementById('miniTeamBoardBtn'),
  miniTeamBoardDot: document.getElementById('miniTeamBoardDot'),
  openTeamBoardBtn: document.getElementById('openTeamBoardBtn'),
  teamBoardBadge: document.getElementById('teamBoardBadge'),
  miniCrmBtn: document.getElementById('miniCrmBtn'),
  openCrmBtn: document.getElementById('openCrmBtn'),
  miniSoidaoBtn: document.getElementById('miniSoidaoBtn'),
  openSoidaoBtn: document.getElementById('openSoidaoBtn'),
  chatSoidaoBtn: document.getElementById('chatSoidaoBtn'),
  miniSlipQueueBtn: document.getElementById('miniSlipQueueBtn'),
  miniSlipQueueDot: document.getElementById('miniSlipQueueDot'),
  openSlipQueueBtn: document.getElementById('openSlipQueueBtn'),
  slipQueueBadge: document.getElementById('slipQueueBadge'),
  miniAuditLogBtn: document.getElementById('miniAuditLogBtn'),
  openAuditLogBtn: document.getElementById('openAuditLogBtn'),
  miniDashboardBtn: document.getElementById('miniDashboardBtn'),
  miniAgentsBtn: document.getElementById('miniAgentsBtn'),
  miniSaasBtn: document.getElementById('miniSaasBtn'),
  miniCampaignsBtn: document.getElementById('miniCampaignsBtn'),
  miniManageChannelsBtn: document.getElementById('miniManageChannelsBtn'),
  miniServerStatusBtn: document.getElementById('miniServerStatusBtn'),
  miniServerStatusDot: document.getElementById('miniServerStatusDot'),
  openServerStatusBtn: document.getElementById('openServerStatusBtn'),
  serverStatusNavPill: document.getElementById('serverStatusNavPill'),
  serverStatusDialog: document.getElementById('serverStatusDialog'),
  srvActiveNodePill: document.getElementById('srvActiveNodePill'),
  srvRefreshBtn: document.getElementById('srvRefreshBtn'),
  srvStatusBanner: document.getElementById('srvStatusBanner'),
  srvBannerTitle: document.getElementById('srvBannerTitle'),
  srvBannerSub: document.getElementById('srvBannerSub'),
  srvMetricsGrid: document.getElementById('srvMetricsGrid'),
  srvAutoPauseBadge: document.getElementById('srvAutoPauseBadge'),
  srvAutoPauseForm: document.getElementById('srvAutoPauseForm'),
  srvAutoPauseEnabled: document.getElementById('srvAutoPauseEnabled'),
  srvThresholdMinInput: document.getElementById('srvThresholdMinInput'),
  srvOnPrimaryDown: document.getElementById('srvOnPrimaryDown'),
  srvControlHint: document.getElementById('srvControlHint'),
  srvSaveAutoPauseBtn: document.getElementById('srvSaveAutoPauseBtn'),
  srvChannelsStatePill: document.getElementById('srvChannelsStatePill'),
  srvPauseAllBtn: document.getElementById('srvPauseAllBtn'),
  srvResumeAllBtn: document.getElementById('srvResumeAllBtn'),
  srvHeartbeatsList: document.getElementById('srvHeartbeatsList'),
  srvIncidentsList: document.getElementById('srvIncidentsList'),
  srvLastCheckedText: document.getElementById('srvLastCheckedText'),
  lineChannelList: document.getElementById('lineChannelList'),
  fbChannelList: document.getElementById('fbChannelList'),
  userAvatarBadge: document.getElementById('userAvatarBadge'),
  userDisplayName: document.getElementById('userDisplayName'),
  userRoleLabel: document.getElementById('userRoleLabel'),
  openAgentsBtn: document.getElementById('openAgentsBtn'),
  openChangePwBtn: document.getElementById('openChangePwBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  openManageChannelsBtn: document.getElementById('openManageChannelsBtn'),
  openAddChannelBtn: document.getElementById('openAddChannelBtn'),
  workspaceBadgeBar: document.getElementById('workspaceBadgeBar'),
  wsBadgeName: document.getElementById('wsBadgeName'),
  wsBadgePlan: document.getElementById('wsBadgePlan'),
  workspaceSwitcher: document.getElementById('workspaceSwitcher'),
  openDashboardBtn: document.getElementById('openDashboardBtn'),
  openSaasAdminBtn: document.getElementById('openSaasAdminBtn'),
  searchInput: document.getElementById('searchInput'),
  searchScopeBar: document.getElementById('searchScopeBar'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  toggleBulkSelectBtn: document.getElementById('toggleBulkSelectBtn'),
  bulkSelectBar: document.getElementById('bulkSelectBar'),
  bulkSelectAllBtn: document.getElementById('bulkSelectAllBtn'),
  bulkMarkRepliedBtn: document.getElementById('bulkMarkRepliedBtn'),
  bulkCancelBtn: document.getElementById('bulkCancelBtn'),
  pendingFolderTab: document.getElementById('pendingFolderTab'),
  tabCountUnreplied: document.getElementById('tabCountUnreplied'),
  tabCountPending: document.getElementById('tabCountPending'),
  tabCountReplied: document.getElementById('tabCountReplied'),
  tabCountResolved: document.getElementById('tabCountResolved'),
  tabCountAll: document.getElementById('tabCountAll'),
  unreadAlertBar: document.getElementById('unreadAlertBar'),
  lineNotifyBtn: document.getElementById('lineNotifyBtn'),
  lineNotifyCount: document.getElementById('lineNotifyCount'),
  fbNotifyBtn: document.getElementById('fbNotifyBtn'),
  fbNotifyCount: document.getElementById('fbNotifyCount'),
  conversationList: document.getElementById('conversationList'),
  chatEmptyState: document.getElementById('chatEmptyState'),
  chatWorkspace: document.getElementById('chatWorkspace'),
  chatCustomerAvatar: document.getElementById('chatCustomerAvatar'),
  chatCustomerName: document.getElementById('chatCustomerName'),
  chatChannelPill: document.getElementById('chatChannelPill'),
  chatPolicyBanner: document.getElementById('chatPolicyBanner'),
  markRepliedBtn: document.getElementById('markRepliedBtn'),
  escalateBtn: document.getElementById('escalateBtn'),
  assignAgentSelect: document.getElementById('assignAgentSelect'),
  convStatusSelect: document.getElementById('convStatusSelect'),
  closeChatBtn: document.getElementById('closeChatBtn'),
  collisionBanner: document.getElementById('collisionBanner'),
  typingIndicatorBar: document.getElementById('typingIndicatorBar'),
  messageList: document.getElementById('messageList'),
  jumpNewMsgBtn: document.getElementById('jumpNewMsgBtn'),
  jumpNewMsgDot: document.getElementById('jumpNewMsgDot'),
  jumpNewMsgText: document.getElementById('jumpNewMsgText'),
  dropOverlay: document.getElementById('dropOverlay'),
  qrPreviewPopover: document.getElementById('qrPreviewPopover'),
  qrPreviewTitle: document.getElementById('qrPreviewTitle'),
  qrPreviewImg: document.getElementById('qrPreviewImg'),
  qrPreviewText: document.getElementById('qrPreviewText'),
  quickReplyBar: document.getElementById('quickReplyBar'),
  openManageQuickReplyBtn: document.getElementById('openManageQuickReplyBtn'),
  openAddQuickReplyBtn: document.getElementById('openAddQuickReplyBtn'),
  slashMenu: document.getElementById('slashMenu'),
  stickerPickerPopover: document.getElementById('stickerPickerPopover'),
  stickerPackTabs: document.getElementById('stickerPackTabs'),
  stickerGrid: document.getElementById('stickerGrid'),
  closeStickerPickerBtn: document.getElementById('closeStickerPickerBtn'),
  openStickerPickerBtn: document.getElementById('openStickerPickerBtn'),
  customStickerFileInput: document.getElementById('customStickerFileInput'),
  uploadCustomStickerBtn: document.getElementById('uploadCustomStickerBtn'),
  pendingImagePreview: document.getElementById('pendingImagePreview'),
  pendingImagesGrid: document.getElementById('pendingImagesGrid'),
  pendingImageName: document.getElementById('pendingImageName'),
  pendingImageHint: document.getElementById('pendingImageHint'),
  addMorePendingImageBtn: document.getElementById('addMorePendingImageBtn'),
  cancelPendingImageBtn: document.getElementById('cancelPendingImageBtn'),
  replyForm: document.getElementById('replyForm'),
  pendingBundleBar: document.getElementById('pendingBundleBar'),
  pendingBundleTitle: document.getElementById('pendingBundleTitle'),
  flushPendingBundleNowBtn: document.getElementById('flushPendingBundleNowBtn'),
  clearPendingBundleBtn: document.getElementById('clearPendingBundleBtn'),
  pendingBundleItems: document.getElementById('pendingBundleItems'),
  pendingQuickButtonsWrap: document.getElementById('pendingQuickButtonsWrap'),
  queueBubbleBtn: document.getElementById('queueBubbleBtn'),
  imageFileInput: document.getElementById('imageFileInput'),
  attachImageBtn: document.getElementById('attachImageBtn'),
  replyInput: document.getElementById('replyInput'),
  infoPanel: document.getElementById('infoPanel'),
  infoPanelBackdrop: document.getElementById('infoPanelBackdrop'),
  toggleInfoPanelBtn: document.getElementById('toggleInfoPanelBtn'),
  infoNoteDot: document.getElementById('infoNoteDot'),
  closeInfoPanelBtn: document.getElementById('closeInfoPanelBtn'),
  aiProviderBadge: document.getElementById('aiProviderBadge'),
  verifyCampaignSelect: document.getElementById('verifyCampaignSelect'),
  evidenceSelectedCount: document.getElementById('evidenceSelectedCount'),
  evidenceThumbGrid: document.getElementById('evidenceThumbGrid'),
  mockAiScenarioSelect: document.getElementById('mockAiScenarioSelect'),
  aiUpsellBox: document.getElementById('aiUpsellBox'),
  runAiVerifyBtn: document.getElementById('runAiVerifyBtn'),
  runManualFallbackBtn: document.getElementById('runManualFallbackBtn'),
  aiVerdictContainer: document.getElementById('aiVerdictContainer'),
  infoCustomerName: document.getElementById('infoCustomerName'),
  infoCustomerNameView: document.getElementById('infoCustomerNameView'),
  editCustomerNameBtn: document.getElementById('editCustomerNameBtn'),
  editCustomerNameForm: document.getElementById('editCustomerNameForm'),
  editCustomerNameInput: document.getElementById('editCustomerNameInput'),
  cancelCustomerNameBtn: document.getElementById('cancelCustomerNameBtn'),
  infoChannelName: document.getElementById('infoChannelName'),
  crmProfileForm: document.getElementById('crmProfileForm'),
  crmTierSelect: document.getElementById('crmTierSelect'),
  crmUsernameInput: document.getElementById('crmUsernameInput'),
  crmPhoneInput: document.getElementById('crmPhoneInput'),
  crmBankInput: document.getElementById('crmBankInput'),
  saveCrmBtn: document.getElementById('saveCrmBtn'),
  aiVerifyPanelWrap: document.getElementById('aiVerifyPanelWrap'),
  crmDialog: document.getElementById('crmDialog'),
  crmCountPill: document.getElementById('crmCountPill'),
  crmChannelFilterSelect: document.getElementById('crmChannelFilterSelect'),
  crmSearchInput: document.getElementById('crmSearchInput'),
  crmDirectoryList: document.getElementById('crmDirectoryList'),
  auditLogDialog: document.getElementById('auditLogDialog'),
  auditLogCountPill: document.getElementById('auditLogCountPill'),
  auditSearchInput: document.getElementById('auditSearchInput'),
  auditLogList: document.getElementById('auditLogList'),
  infoTagsContainer: document.getElementById('infoTagsContainer'),
  addTagForm: document.getElementById('addTagForm'),
  newTagInput: document.getElementById('newTagInput'),
  customerNotesInput: document.getElementById('customerNotesInput'),
  saveNotesBtn: document.getElementById('saveNotesBtn'),
  simulatorDialog: document.getElementById('simulatorDialog'),
  simulatorForm: document.getElementById('simulatorForm'),
  simChannelSelect: document.getElementById('simChannelSelect'),
  simCustomerName: document.getElementById('simCustomerName'),
  simExternalUserId: document.getElementById('simExternalUserId'),
  simMessageText: document.getElementById('simMessageText'),
  simImageFilesInput: document.getElementById('simImageFilesInput'),
  simPickImagesBtn: document.getElementById('simPickImagesBtn'),
  simGen2ProofsBtn: document.getElementById('simGen2ProofsBtn'),
  simClearImagesBtn: document.getElementById('simClearImagesBtn'),
  simImagePreviewList: document.getElementById('simImagePreviewList'),
  addChannelDialog: document.getElementById('addChannelDialog'),
  addChannelForm: document.getElementById('addChannelForm'),
  addQuickReplyDialog: document.getElementById('addQuickReplyDialog'),
  addQuickReplyForm: document.getElementById('addQuickReplyForm'),
  addQrExtraBubbleBtn: document.getElementById('addQrExtraBubbleBtn'),
  qrExtraBubblesList: document.getElementById('qrExtraBubblesList'),
  qrQuickButtonsInput: document.getElementById('qrQuickButtonsInput'),
  qrQuickButtonsPreview: document.getElementById('qrQuickButtonsPreview'),
  qrModalHeading: document.getElementById('qrModalHeading'),
  qrSubmitBtn: document.getElementById('qrSubmitBtn'),
  qrChannelSelect: document.getElementById('qrChannelSelect'),
  qrShortcutInput: document.getElementById('qrShortcutInput'),
  qrTitleInput: document.getElementById('qrTitleInput'),
  qrContentInput: document.getElementById('qrContentInput'),
  qrImageFileInput: document.getElementById('qrImageFileInput'),
  qrAttachImageBtn: document.getElementById('qrAttachImageBtn'),
  qrImageStatus: document.getElementById('qrImageStatus'),
  qrRemoveImageBtn: document.getElementById('qrRemoveImageBtn'),
  qrModalPreviewImg: document.getElementById('qrModalPreviewImg'),
  qrModalPreviewText: document.getElementById('qrModalPreviewText'),
  manageQuickRepliesDialog: document.getElementById('manageQuickRepliesDialog'),
  qrManageScopeSelect: document.getElementById('qrManageScopeSelect'),
  qrManageAddNewBtn: document.getElementById('qrManageAddNewBtn'),
  qrManageList: document.getElementById('qrManageList'),
  campaignsDialog: document.getElementById('campaignsDialog'),
  openCampaignsBtn: document.getElementById('openCampaignsBtn'),
  campManageSelect: document.getElementById('campManageSelect'),
  toggleNewCampBtn: document.getElementById('toggleNewCampBtn'),
  newCampaignForm: document.getElementById('newCampaignForm'),
  cancelNewCampBtn: document.getElementById('cancelNewCampBtn'),
  newCampName: document.getElementById('newCampName'),
  newCampMinConf: document.getElementById('newCampMinConf'),
  newCampRules: document.getElementById('newCampRules'),
  newCampTemplate: document.getElementById('newCampTemplate'),
  statAvailable: document.getElementById('statAvailable'),
  statClaimed: document.getElementById('statClaimed'),
  statTotal: document.getElementById('statTotal'),
  xlsFileInput: document.getElementById('xlsFileInput'),
  uploadXlsBtn: document.getElementById('uploadXlsBtn'),
  exportXlsLink: document.getElementById('exportXlsLink'),
  pasteCodesInput: document.getElementById('pasteCodesInput'),
  importPastedCodesBtn: document.getElementById('importPastedCodesBtn'),
  voucherTableBody: document.getElementById('voucherTableBody'),
  changePwDialog: document.getElementById('changePwDialog'),
  selfProfileForm: document.getElementById('selfProfileForm'),
  profileDisplayNameInput: document.getElementById('profileDisplayNameInput'),
  profileFullNameInput: document.getElementById('profileFullNameInput'),
  profileBirthDateInput: document.getElementById('profileBirthDateInput'),
  saveProfileBtn: document.getElementById('saveProfileBtn'),
  changePwForm: document.getElementById('changePwForm'),
  curPwInput: document.getElementById('curPwInput'),
  newPwInput: document.getElementById('newPwInput'),
  totpStatusPill: document.getElementById('totpStatusPill'),
  totpOffPanel: document.getElementById('totpOffPanel'),
  startTotpSetupBtn: document.getElementById('startTotpSetupBtn'),
  totpSetupPanel: document.getElementById('totpSetupPanel'),
  totpQrBox: document.getElementById('totpQrBox'),
  totpSecretText: document.getElementById('totpSecretText'),
  copyTotpSecretBtn: document.getElementById('copyTotpSecretBtn'),
  totpEnableForm: document.getElementById('totpEnableForm'),
  totpEnablePwInput: document.getElementById('totpEnablePwInput'),
  totpEnableCodeInput: document.getElementById('totpEnableCodeInput'),
  cancelTotpSetupBtn: document.getElementById('cancelTotpSetupBtn'),
  totpRecoveryBox: document.getElementById('totpRecoveryBox'),
  totpRecoveryGrid: document.getElementById('totpRecoveryGrid'),
  copyRecoveryCodesBtn: document.getElementById('copyRecoveryCodesBtn'),
  totpOnPanel: document.getElementById('totpOnPanel'),
  openDisableTotpBtn: document.getElementById('openDisableTotpBtn'),
  totpDisableForm: document.getElementById('totpDisableForm'),
  totpDisablePwInput: document.getElementById('totpDisablePwInput'),
  totpDisableCodeInput: document.getElementById('totpDisableCodeInput'),
  cancelTotpDisableBtn: document.getElementById('cancelTotpDisableBtn'),
  agentsDialog: document.getElementById('agentsDialog'),
  agentsQuotaPill: document.getElementById('agentsQuotaPill'),
  agTeamFilterPills: document.getElementById('agTeamFilterPills'),
  agSearchInput: document.getElementById('agSearchInput'),
  openNewAgentFormBtn: document.getElementById('openNewAgentFormBtn'),
  agentEditorForm: document.getElementById('agentEditorForm'),
  agentEditorTitle: document.getElementById('agentEditorTitle'),
  agNameInput: document.getElementById('agNameInput'),
  agEmailInput: document.getElementById('agEmailInput'),
  agPasswordInput: document.getElementById('agPasswordInput'),
  agPwHint: document.getElementById('agPwHint'),
  agRoleSelect: document.getElementById('agRoleSelect'),
  agJobTitleInput: document.getElementById('agJobTitleInput'),
  agDeptSelect: document.getElementById('agDeptSelect'),
  agPersonalInfoWrap: document.getElementById('agPersonalInfoWrap'),
  agFullNameInput: document.getElementById('agFullNameInput'),
  agBirthDateInput: document.getElementById('agBirthDateInput'),
  agShopsSection: document.getElementById('agShopsSection'),
  agShopScopeSelect: document.getElementById('agShopScopeSelect'),
  agShopCheckboxes: document.getElementById('agShopCheckboxes'),
  agPermMatrixSection: document.getElementById('agPermMatrixSection'),
  agPermMatrixHint: document.getElementById('agPermMatrixHint'),
  agPermOverrideCount: document.getElementById('agPermOverrideCount'),
  agPermMatrixResetBtn: document.getElementById('agPermMatrixResetBtn'),
  agPermMatrixContainer: document.getElementById('agPermMatrixContainer'),
  cancelAgentEditorBtn: document.getElementById('cancelAgentEditorBtn'),
  agentsListContainer: document.getElementById('agentsListContainer'),
  assignShopsDialog: document.getElementById('assignShopsDialog'),
  assignShopsTitle: document.getElementById('assignShopsTitle'),
  assignShopsSub: document.getElementById('assignShopsSub'),
  assignShopsCloseX: document.getElementById('assignShopsCloseX'),
  assignShopsScopeAllBtn: document.getElementById('assignShopsScopeAllBtn'),
  assignShopsScopeSelBtn: document.getElementById('assignShopsScopeSelBtn'),
  assignShopsGridWrap: document.getElementById('assignShopsGridWrap'),
  assignShopsAllHint: document.getElementById('assignShopsAllHint'),
  assignShopsCheckboxes: document.getElementById('assignShopsCheckboxes'),
  assignShopsSelectAllBtn: document.getElementById('assignShopsSelectAllBtn'),
  assignShopsClearBtn: document.getElementById('assignShopsClearBtn'),
  assignShopsCancelBtn: document.getElementById('assignShopsCancelBtn'),
  assignShopsSaveBtn: document.getElementById('assignShopsSaveBtn'),
  agTabStaffBtn: document.getElementById('agTabStaffBtn'),
  agTabRolesBtn: document.getElementById('agTabRolesBtn'),
  agTabRolesCount: document.getElementById('agTabRolesCount'),
  agRolesPanel: document.getElementById('agRolesPanel'),
  openNewRoleFormBtn: document.getElementById('openNewRoleFormBtn'),
  roleEditorForm: document.getElementById('roleEditorForm'),
  roleEditorTitle: document.getElementById('roleEditorTitle'),
  roleNameInput: document.getElementById('roleNameInput'),
  roleColorInput: document.getElementById('roleColorInput'),
  roleColorPalette: document.getElementById('roleColorPalette'),
  rolePermCheckboxes: document.getElementById('rolePermCheckboxes'),
  cancelRoleEditorBtn: document.getElementById('cancelRoleEditorBtn'),
  roleMatrixDirtyBar: document.getElementById('roleMatrixDirtyBar'),
  roleMatrixDirtyLabel: document.getElementById('roleMatrixDirtyLabel'),
  roleMatrixResetBtn: document.getElementById('roleMatrixResetBtn'),
  roleMatrixSaveBtn: document.getElementById('roleMatrixSaveBtn'),
  rolesListContainer: document.getElementById('rolesListContainer'),
  agTabDeptsBtn: document.getElementById('agTabDeptsBtn'),
  agTabDeptsCount: document.getElementById('agTabDeptsCount'),
  agStaffPanel: document.getElementById('agStaffPanel'),
  agDeptsPanel: document.getElementById('agDeptsPanel'),
  openNewDeptFormBtn: document.getElementById('openNewDeptFormBtn'),
  deptEditorForm: document.getElementById('deptEditorForm'),
  deptEditorTitle: document.getElementById('deptEditorTitle'),
  deptNameInput: document.getElementById('deptNameInput'),
  deptColorInput: document.getElementById('deptColorInput'),
  deptColorPalette: document.getElementById('deptColorPalette'),
  deptMemberCheckboxes: document.getElementById('deptMemberCheckboxes'),
  cancelDeptEditorBtn: document.getElementById('cancelDeptEditorBtn'),
  departmentsListContainer: document.getElementById('departmentsListContainer'),
  manageChannelsDialog: document.getElementById('manageChannelsDialog'),
  channelsQuotaPill: document.getElementById('channelsQuotaPill'),
  liveEnvBanner: document.getElementById('liveEnvBanner'),
  editChannelForm: document.getElementById('editChannelForm'),
  editChannelHeading: document.getElementById('editChannelHeading'),
  editChName: document.getElementById('editChName'),
  editChExternalId: document.getElementById('editChExternalId'),
  editChAccessToken: document.getElementById('editChAccessToken'),
  editChSecretWrap: document.getElementById('editChSecretWrap'),
  editChSecret: document.getElementById('editChSecret'),
  editChThemeColor: document.getElementById('editChThemeColor'),
  editChColorPalette: document.getElementById('editChColorPalette'),
  newChThemeColor: document.getElementById('newChThemeColor'),
  newChColorPalette: document.getElementById('newChColorPalette'),
  cancelEditChannelBtn: document.getElementById('cancelEditChannelBtn'),
  manageChannelsList: document.getElementById('manageChannelsList'),
  manageAddChannelBtn: document.getElementById('manageAddChannelBtn'),
  manageChSearchInput: document.getElementById('manageChSearchInput'),
  dashboardDialog: document.getElementById('dashboardDialog'),
  dashHeading: document.getElementById('dashHeading'),
  dashSubheading: document.getElementById('dashSubheading'),
  dashRangeSelect: document.getElementById('dashRangeSelect'),
  dashRangePills: document.getElementById('dashRangePills'),
  dashSingleDayWrap: document.getElementById('dashSingleDayWrap'),
  dashSingleDate: document.getElementById('dashSingleDate'),
  dashPrevDayBtn: document.getElementById('dashPrevDayBtn'),
  dashNextDayBtn: document.getElementById('dashNextDayBtn'),
  dashCustomDateWrap: document.getElementById('dashCustomDateWrap'),
  dashStartDate: document.getElementById('dashStartDate'),
  dashEndDate: document.getElementById('dashEndDate'),
  dashApplyDateBtn: document.getElementById('dashApplyDateBtn'),
  dashSlaSelect: document.getElementById('dashSlaSelect'),
  dashExportCsvBtn: document.getElementById('dashExportCsvBtn'),
  dashKpiGrid: document.getElementById('dashKpiGrid'),
  dashPeakSummary: document.getElementById('dashPeakSummary'),
  dashPeakChart: document.getElementById('dashPeakChart'),
  dashTrendSummary: document.getElementById('dashTrendSummary'),
  dashTrendModeTabs: document.getElementById('dashTrendModeTabs'),
  dashTrendLegend: document.getElementById('dashTrendLegend'),
  dashTrendChart: document.getElementById('dashTrendChart'),
  dashChannelsBody: document.getElementById('dashChannelsBody'),
  dashTeamFilterPills: document.getElementById('dashTeamFilterPills'),
  dashAgentsBody: document.getElementById('dashAgentsBody'),
  dashVoucherStats: document.getElementById('dashVoucherStats'),
  saasAdminDialog: document.getElementById('saasAdminDialog'),
  saasKpiGrid: document.getElementById('saasKpiGrid'),
  toggleNewWsBtn: document.getElementById('toggleNewWsBtn'),
  newWorkspaceForm: document.getElementById('newWorkspaceForm'),
  wsNameInput: document.getElementById('wsNameInput'),
  wsPlanSelect: document.getElementById('wsPlanSelect'),
  wsExpiresInput: document.getElementById('wsExpiresInput'),
  wsMaxChannelsInput: document.getElementById('wsMaxChannelsInput'),
  wsMaxAgentsInput: document.getElementById('wsMaxAgentsInput'),
  wsAiEnabledCheck: document.getElementById('wsAiEnabledCheck'),
  wsOwnerNameInput: document.getElementById('wsOwnerNameInput'),
  wsOwnerEmailInput: document.getElementById('wsOwnerEmailInput'),
  wsOwnerPasswordInput: document.getElementById('wsOwnerPasswordInput'),
  wsContactNotesInput: document.getElementById('wsContactNotesInput'),
  cancelNewWsBtn: document.getElementById('cancelNewWsBtn'),
  editWorkspaceForm: document.getElementById('editWorkspaceForm'),
  editWsHeading: document.getElementById('editWsHeading'),
  editWsName: document.getElementById('editWsName'),
  editWsOwnerName: document.getElementById('editWsOwnerName'),
  editWsOwnerEmail: document.getElementById('editWsOwnerEmail'),
  editWsPlan: document.getElementById('editWsPlan'),
  editWsExpires: document.getElementById('editWsExpires'),
  editWsSessionHours: document.getElementById('editWsSessionHours'),
  editWsMaxChannels: document.getElementById('editWsMaxChannels'),
  editWsMaxAgents: document.getElementById('editWsMaxAgents'),
  editWsAiEnabled: document.getElementById('editWsAiEnabled'),
  editWsRequire2fa: document.getElementById('editWsRequire2fa'),
  editWsBundleMode: document.getElementById('editWsBundleMode'),
  editWsContactNotes: document.getElementById('editWsContactNotes'),
  cancelEditWsBtn: document.getElementById('cancelEditWsBtn'),
  saasCredsBanner: document.getElementById('saasCredsBanner'),
  saasCredsTitle: document.getElementById('saasCredsTitle'),
  saasCredsText: document.getElementById('saasCredsText'),
  copySaasCredsBtn: document.getElementById('copySaasCredsBtn'),
  dismissSaasCredsBtn: document.getElementById('dismissSaasCredsBtn'),
  saasWorkspacesList: document.getElementById('saasWorkspacesList'),
  teamBoardDialog: document.getElementById('teamBoardDialog'),
  teamTabTasksBtn: document.getElementById('teamTabTasksBtn'),
  teamTabAnnBtn: document.getElementById('teamTabAnnBtn'),
  teamTabTasksCount: document.getElementById('teamTabTasksCount'),
  teamTabAnnCount: document.getElementById('teamTabAnnCount'),
  teamTasksPanel: document.getElementById('teamTasksPanel'),
  teamAnnouncementsPanel: document.getElementById('teamAnnouncementsPanel'),
  toggleNewTaskBtn: document.getElementById('toggleNewTaskBtn'),
  newTaskForm: document.getElementById('newTaskForm'),
  taskTitleInput: document.getElementById('taskTitleInput'),
  taskDescInput: document.getElementById('taskDescInput'),
  taskPeoplePickerWrap: document.getElementById('taskPeoplePickerWrap'),
  taskAssigneeCheckboxes: document.getElementById('taskAssigneeCheckboxes'),
  taskDeptPickerWrap: document.getElementById('taskDeptPickerWrap'),
  taskDeptSelect: document.getElementById('taskDeptSelect'),
  taskChannelSelect: document.getElementById('taskChannelSelect'),
  taskPrioritySelect: document.getElementById('taskPrioritySelect'),
  taskDueInput: document.getElementById('taskDueInput'),
  taskAttachFileInput: document.getElementById('taskAttachFileInput'),
  taskAttachBtn: document.getElementById('taskAttachBtn'),
  taskAttachPreview: document.getElementById('taskAttachPreview'),
  cancelNewTaskBtn: document.getElementById('cancelNewTaskBtn'),
  teamTasksList: document.getElementById('teamTasksList'),
  toggleNewAnnBtn: document.getElementById('toggleNewAnnBtn'),
  newAnnForm: document.getElementById('newAnnForm'),
  annFormHeading: document.getElementById('annFormHeading'),
  annSubmitBtn: document.getElementById('annSubmitBtn'),
  annTitleInput: document.getElementById('annTitleInput'),
  annBodyInput: document.getElementById('annBodyInput'),
  annPrioritySelect: document.getElementById('annPrioritySelect'),
  annTargetDeptSelect: document.getElementById('annTargetDeptSelect'),
  annPinnedInput: document.getElementById('annPinnedInput'),
  annAttachFileInput: document.getElementById('annAttachFileInput'),
  annAttachBtn: document.getElementById('annAttachBtn'),
  annAttachPreview: document.getElementById('annAttachPreview'),
  cancelNewAnnBtn: document.getElementById('cancelNewAnnBtn'),
  teamAnnouncementsList: document.getElementById('teamAnnouncementsList'),
  soidaoDialog: document.getElementById('soidaoDialog'),
  soidaoSiteSwitcher: document.getElementById('soidaoSiteSwitcher'),
  soidaoActiveBrandBadge: document.getElementById('soidaoActiveBrandBadge'),
  soidaoRoundBadge: document.getElementById('soidaoRoundBadge'),
  soidaoExternalLink: document.getElementById('soidaoExternalLink'),
  soidaoRefreshBtn: document.getElementById('soidaoRefreshBtn'),
  soidaoUnconfiguredBox: document.getElementById('soidaoUnconfiguredBox'),
  soidaoMainContent: document.getElementById('soidaoMainContent'),
  soidaoStatPending: document.getElementById('soidaoStatPending'),
  soidaoStatPendingCredit: document.getElementById('soidaoStatPendingCredit'),
  soidaoStatLocked: document.getElementById('soidaoStatLocked'),
  soidaoStatLockedCredit: document.getElementById('soidaoStatLockedCredit'),
  soidaoStatPaid: document.getElementById('soidaoStatPaid'),
  soidaoStatPaidCredit: document.getElementById('soidaoStatPaidCredit'),
  soidaoTabLookupBtn: document.getElementById('soidaoTabLookupBtn'),
  soidaoTabReconBtn: document.getElementById('soidaoTabReconBtn'),
  soidaoTabImportBtn: document.getElementById('soidaoTabImportBtn'),
  soidaoLookupPanel: document.getElementById('soidaoLookupPanel'),
  soidaoReconPanel: document.getElementById('soidaoReconPanel'),
  soidaoImportPanel: document.getElementById('soidaoImportPanel'),
  soidaoImportTargetBanner: document.getElementById('soidaoImportTargetBanner'),
  soidaoImportTargetLabel: document.getElementById('soidaoImportTargetLabel'),
  soidaoImportDropzone: document.getElementById('soidaoImportDropzone'),
  soidaoImportFileInput: document.getElementById('soidaoImportFileInput'),
  soidaoImportFileName: document.getElementById('soidaoImportFileName'),
  soidaoImportDateInput: document.getElementById('soidaoImportDateInput'),
  soidaoImportDateHint: document.getElementById('soidaoImportDateHint'),
  soidaoImportNoteInput: document.getElementById('soidaoImportNoteInput'),
  soidaoImportRawText: document.getElementById('soidaoImportRawText'),
  soidaoImportPreviewBtn: document.getElementById('soidaoImportPreviewBtn'),
  soidaoImportResetBtn: document.getElementById('soidaoImportResetBtn'),
  soidaoImportGuardBox: document.getElementById('soidaoImportGuardBox'),
  soidaoImportPreviewBox: document.getElementById('soidaoImportPreviewBox'),
  soidaoImportHistoryRefreshBtn: document.getElementById('soidaoImportHistoryRefreshBtn'),
  soidaoImportHistoryWrap: document.getElementById('soidaoImportHistoryWrap'),
  soidaoSearchForm: document.getElementById('soidaoSearchForm'),
  soidaoSearchInput: document.getElementById('soidaoSearchInput'),
  soidaoSearchBtn: document.getElementById('soidaoSearchBtn'),
  soidaoClearSearchBtn: document.getElementById('soidaoClearSearchBtn'),
  soidaoQuickPeerBar: document.getElementById('soidaoQuickPeerBar'),
  soidaoLookupResult: document.getElementById('soidaoLookupResult'),
  soidaoQueueList: document.getElementById('soidaoQueueList'),
  soidaoReconContent: document.getElementById('soidaoReconContent'),
  lightboxDialog: document.getElementById('lightboxDialog'),
  lightboxStage: document.getElementById('lightboxStage'),
  lightboxImg: document.getElementById('lightboxImg'),
  lightboxCounterPill: document.getElementById('lightboxCounterPill'),
  lightboxCaptionText: document.getElementById('lightboxCaptionText'),
  lightboxPrevBtn: document.getElementById('lightboxPrevBtn'),
  lightboxNextBtn: document.getElementById('lightboxNextBtn'),
  lightboxThumbStrip: document.getElementById('lightboxThumbStrip'),
  lightboxZoomOutBtn: document.getElementById('lightboxZoomOutBtn'),
  lightboxZoomInBtn: document.getElementById('lightboxZoomInBtn'),
  lightboxZoomLabel: document.getElementById('lightboxZoomLabel'),
  lightboxRotateBtn: document.getElementById('lightboxRotateBtn'),
  lightboxResetBtn: document.getElementById('lightboxResetBtn'),
  lightboxCopyBtn: document.getElementById('lightboxCopyBtn'),
  lightboxDownloadBtn: document.getElementById('lightboxDownloadBtn'),
  lightboxSendSlipBtn: document.getElementById('lightboxSendSlipBtn'),
  submitSlipDialog: document.getElementById('submitSlipDialog'),
  submitSlipForm: document.getElementById('submitSlipForm'),
  submitSlipThumbBtn: document.getElementById('submitSlipThumbBtn'),
  submitSlipThumb: document.getElementById('submitSlipThumb'),
  submitSlipPeerInfo: document.getElementById('submitSlipPeerInfo'),
  submitSlipPrecheckBox: document.getElementById('submitSlipPrecheckBox'),
  submitSlipAmountInput: document.getElementById('submitSlipAmountInput'),
  submitSlipUsernameInput: document.getElementById('submitSlipUsernameInput'),
  submitSlipNoteInput: document.getElementById('submitSlipNoteInput'),
  submitSlipConfirmBtn: document.getElementById('submitSlipConfirmBtn'),
  slipQueueDialog: document.getElementById('slipQueueDialog'),
  slipQueueCountPill: document.getElementById('slipQueueCountPill'),
  slipQueueRefreshBtn: document.getElementById('slipQueueRefreshBtn'),
  slipQueueSearchInput: document.getElementById('slipQueueSearchInput'),
  slipQueueList: document.getElementById('slipQueueList'),
  toast: document.getElementById('toast'),
};

// -----------------------------------------------------------------------------
// API & Toast Helpers
// -----------------------------------------------------------------------------
async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    showLoginScreen('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    throw new Error(data.error || 'กรุณาเข้าสู่ระบบ');
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

let toastTimer;
function showToast(msg, { platform = null, onClick = null } = {}) {
  els.toast.replaceChildren();
  if (platform) {
    const dot = document.createElement('span');
    dot.className = `notify-dot ${platform}`;
    els.toast.append(dot);
  }
  const textNode = document.createElement('span');
  textNode.textContent = msg;
  els.toast.append(textNode);

  els.toast.classList.toggle('clickable', typeof onClick === 'function');
  els.toast.onclick = typeof onClick === 'function'
    ? () => {
        els.toast.classList.add('hidden');
        onClick();
      }
    : null;

  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 4200);
}

// -----------------------------------------------------------------------------
// 1. Web Audio Notification Sound + Browser Tab Title
// -----------------------------------------------------------------------------
let audioCtx = null;

function playNotificationSound(platform = 'line') {
  if (!state.soundEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const notes = platform === 'line' ? [880, 1174.66] : [659.25, 987.77];

    notes.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);

      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.22);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.24);
    });
  } catch {
    // Browser autoplay policies may block sound before first user interaction
  }
}

function updateSoundButtonUI() {
  els.soundToggleBtn.textContent = state.soundEnabled ? '🔔' : '🔕';
  els.soundToggleBtn.className = `sound-btn ${state.soundEnabled ? 'on' : 'off'}`;
  els.soundToggleBtn.setAttribute('aria-pressed', String(state.soundEnabled));
  els.soundToggleBtn.title = state.soundEnabled
    ? 'เสียงแจ้งเตือน: เปิดอยู่ (คลิกเพื่อปิด)'
    : 'เสียงแจ้งเตือน: ปิดอยู่ (คลิกเพื่อเปิด)';
}

function updateTabTitle(totalUnread) {
  document.title = totalUnread > 0 ? `(${totalUnread}) ${BASE_TITLE}` : BASE_TITLE;
}

// -----------------------------------------------------------------------------
// 2. Collision Detection (Presence & Typing Sync)
// -----------------------------------------------------------------------------
let typingIdleTimer = null;
let lastPresenceSent = { conversationId: null, isTyping: false, at: 0 };

async function reportPresence({
  conversationId = state.activeConversationId,
  isTyping = false,
  force = false,
} = {}) {
  const targetConvId = conversationId || null;
  const typingFlag = Boolean(isTyping && targetConvId);
  const now = Date.now();

  // Throttle repeated identical presence updates (avoid spamming POST /api/presence on every keystroke)
  if (
    !force &&
    lastPresenceSent.conversationId === targetConvId &&
    lastPresenceSent.isTyping === typingFlag &&
    now - lastPresenceSent.at < (typingFlag ? 2000 : 15000)
  ) {
    return;
  }

  lastPresenceSent = { conversationId: targetConvId, isTyping: typingFlag, at: now };

  try {
    await api('/api/presence', {
      method: 'POST',
      body: JSON.stringify({
        clientId: state.clientId,
        agentId: state.currentAgentId,
        conversationId: targetConvId,
        isTyping: typingFlag,
      }),
    });
  } catch {
    // Non-critical background sync
  }
}

function getOtherViewers(conversationId) {
  const list = state.presence[conversationId] || [];
  return list.filter((p) => p.clientId !== state.clientId);
}

function renderCollisionBanner() {
  if (!state.activeConversationId) {
    els.collisionBanner.classList.add('hidden');
    els.collisionBanner.classList.remove('is-typing');
    if (els.typingIndicatorBar) els.typingIndicatorBar.classList.add('hidden');
    return;
  }
  const others = getOtherViewers(state.activeConversationId);
  if (others.length === 0) {
    els.collisionBanner.classList.add('hidden');
    els.collisionBanner.classList.remove('is-typing');
    if (els.typingIndicatorBar) els.typingIndicatorBar.classList.add('hidden');
    return;
  }

  const typingAgents = [...new Set(others.filter((o) => o.isTyping).map((o) => o.agentName))];
  const viewingAgents = [...new Set(others.filter((o) => !o.isTyping).map((o) => o.agentName))];

  const parts = [];
  if (typingAgents.length > 0) {
    parts.push(`✍️ ${typingAgents.join(', ')} กำลังพิมพ์ตอบลูกค้าในห้องนี้อยู่!`);
  }
  if (viewingAgents.length > 0) {
    parts.push(`👁 ${viewingAgents.join(', ')} กำลังเปิดดูห้องแชทนี้อยู่`);
  }

  els.collisionBanner.textContent = `⚠️ ${parts.join(' · ')} (ระวังตอบชนกัน)`;
  els.collisionBanner.classList.toggle('is-typing', typingAgents.length > 0);
  els.collisionBanner.classList.remove('hidden');

  if (els.typingIndicatorBar) {
    if (typingAgents.length > 0) {
      const dots = document.createElement('span');
      dots.className = 'typing-dots';
      dots.setAttribute('aria-hidden', 'true');
      dots.append(
        document.createElement('span'),
        document.createElement('span'),
        document.createElement('span')
      );
      const label = document.createElement('span');
      label.textContent = `✍️ ${typingAgents.join(', ')} กำลังพิมพ์ตอบแชทนี้อยู่...`;
      els.typingIndicatorBar.replaceChildren(dots, label);
      els.typingIndicatorBar.classList.remove('hidden');
    } else {
      els.typingIndicatorBar.classList.add('hidden');
    }
  }
}

// -----------------------------------------------------------------------------
// 3. SLA Wait Timer Helper
// -----------------------------------------------------------------------------
function getSlaInfo(conv) {
  if (conv.is_replied || conv.status === 'resolved') return null;
  const refIso = conv.last_customer_msg_at || conv.last_message_at;
  if (!refIso) return null;

  const diffMin = Math.max(0, Math.floor((Date.now() - Date.parse(refIso)) / 60_000));
  if (diffMin < 1) {
    return { level: 'ok', label: 'รอ <1 นาที' };
  }
  if (diffMin < 5) {
    return { level: 'ok', label: `รอ ${diffMin} นาที` };
  }
  if (diffMin < 15) {
    return { level: 'warn', label: `⏱ รอ ${diffMin} นาที` };
  }
  if (diffMin < 60) {
    return { level: 'urgent', label: `🔥 รอ ${diffMin} นาที` };
  }
  const hours = Math.floor(diffMin / 60);
  return { level: 'urgent', label: `🔥 รอ ${hours} ชม.+` };
}

// -----------------------------------------------------------------------------
// 4. Image Upload, Drag & Drop, Paste & Lightbox
// -----------------------------------------------------------------------------
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}

const MAX_PENDING_IMAGES = 5;

async function handleImageFiles(filesInput) {
  if (!state.activeConversationId) return;
  const rawList = Array.from(filesInput || []).filter(Boolean);
  if (rawList.length === 0) return;

  const validFiles = rawList.filter((f) => f.type && f.type.startsWith('image/'));
  if (validFiles.length === 0) {
    showToast('รองรับเฉพาะไฟล์รูปภาพ (PNG, JPG, WEBP, GIF)');
    return;
  }

  const queuedAtomic = countAtomicBubbles(state.pendingQueuedBubbles || []);
  const currentCount = (state.pendingImages || []).length;
  const maxRemaining = Math.max(0, MAX_PENDING_IMAGES - queuedAtomic - currentCount);
  if (maxRemaining <= 0) {
    showToast('แนบครบสูงสุด 5 รูป/บอลลูนแล้ว (ตามข้อจำกัดของ LINE) — กดส่งก่อนแล้วค่อยแนบเพิ่มครับ');
    return;
  }

  const toUpload = validFiles.slice(0, maxRemaining);
  const skipped = validFiles.length - toUpload.length;

  try {
    showToast(toUpload.length > 1 ? `กำลังอัปโหลด ${toUpload.length} รูปภาพ...` : 'กำลังอัปโหลดรูปภาพ...');
    let uploadedCount = 0;
    for (const file of toUpload) {
      const dataUrl = await fileToDataUrl(file);
      const uploaded = await api('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      state.pendingImages.push({
        url: uploaded.url,
        filename: file.name || 'รูปภาพจากคลิปบอร์ด',
      });
      uploadedCount += 1;
    }
    renderPendingImage();
    renderPendingBundleBar();
    els.replyInput.focus();
    if (skipped > 0) {
      showToast(`แนบแล้ว ${uploadedCount} รูป (ข้าม ${skipped} รูปเพราะ LINE รองรับสูงสุด 5 บอลลูน/ครั้ง)`);
    } else if (state.pendingImages.length > 1) {
      showToast(`แนบรูปพร้อมส่งแล้ว ${state.pendingImages.length} รูป — ส่งพร้อมกันได้ใน 1 คูปองฟรี!`);
    }
  } catch (err) {
    renderPendingImage();
    renderPendingBundleBar();
    showToast(`อัปโหลดรูปไม่สำเร็จ: ${err.message}`);
  }
}

async function handleImageFile(file) {
  return handleImageFiles(file ? [file] : []);
}

function renderPendingImage() {
  const imgs = Array.isArray(state.pendingImages) ? state.pendingImages : [];
  if (imgs.length === 0) {
    els.pendingImagePreview?.classList.add('hidden');
    els.pendingImagesGrid?.replaceChildren();
    syncComposerBundleModeUI();
    return;
  }

  const queuedAtomic = countAtomicBubbles(state.pendingQueuedBubbles || []);
  const canAddMore = queuedAtomic + imgs.length < MAX_PENDING_IMAGES;
  if (els.pendingImageName) {
    els.pendingImageName.textContent = imgs.length === 1
      ? `รูปพร้อมส่ง (1 รูป): ${imgs[0].filename}`
      : `แนบรูปพร้อมส่ง ${imgs.length} รูป (ส่งพร้อมกันใน 1 คูปองฟรี)`;
  }
  if (els.pendingImageHint) {
    els.pendingImageHint.textContent = canAddMore
      ? `เพิ่มรูปต่อได้อีก ${MAX_PENDING_IMAGES - queuedAtomic - imgs.length} รูป (กด + เพิ่มรูป, วาง Ctrl+V, หรือลากวาง) หรือพิมพ์คำบรรยายเพิ่มได้เลย`
      : 'ครบสูงสุด 5 รูป/บอลลูนแล้ว — กดส่งข้อความได้เลย';
  }
  if (els.addMorePendingImageBtn) {
    els.addMorePendingImageBtn.classList.toggle('hidden', !canAddMore);
  }

  if (els.pendingImagesGrid) {
    const tiles = imgs.map((imgObj, idx) => {
      const tile = document.createElement('div');
      tile.className = 'pending-img-tile';
      tile.title = imgObj.filename || `รูปที่ ${idx + 1}`;

      const im = document.createElement('img');
      im.src = imgObj.url;
      im.alt = imgObj.filename || `รูปที่ ${idx + 1}`;

      const num = document.createElement('span');
      num.className = 'pending-img-num';
      num.textContent = `#${idx + 1}`;

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'pending-img-remove';
      rmBtn.setAttribute('aria-label', `ลบรูปที่ ${idx + 1}`);
      rmBtn.title = 'ลบรูปนี้';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        state.pendingImages.splice(idx, 1);
        renderPendingImage();
        renderPendingBundleBar();
      });

      tile.append(im, num, rmBtn);
      return tile;
    });
    els.pendingImagesGrid.replaceChildren(...tiles);
  }

  els.pendingImagePreview?.classList.remove('hidden');
  syncComposerBundleModeUI();
}

function applyLightboxTransform() {
  if (!els.lightboxImg) return;
  const z = Math.max(0.5, Math.min(3.5, state.lightboxZoom || 1));
  state.lightboxZoom = z;
  const deg = ((state.lightboxRotate || 0) % 360 + 360) % 360;
  state.lightboxRotate = deg;
  els.lightboxImg.style.transform = `scale(${z}) rotate(${deg}deg)`;
  if (els.lightboxZoomLabel) {
    els.lightboxZoomLabel.textContent = `${Math.round(z * 100)}%`;
  }
}

function downloadChatImage(imageUrl, suggestedName = '') {
  if (!imageUrl) return;
  const cleanName = suggestedName || `dmcare_img_${Date.now()}.png`;
  const href = `/api/media/download?url=${encodeURIComponent(imageUrl)}&name=${encodeURIComponent(cleanName)}`;
  const a = document.createElement('a');
  a.href = href;
  a.download = cleanName;
  a.rel = 'noopener noreferrer';
  document.body.append(a);
  a.click();
  a.remove();
  showToast('กำลังบันทึกรูปภาพลงเครื่อง... ⬇️');
}

async function fetchSameOriginImageBlob(imageUrl) {
  const proxyUrl = `/api/media/download?inline=1&url=${encodeURIComponent(imageUrl)}`;
  const res = await fetch(proxyUrl, { credentials: 'same-origin' });
  if (res.ok) return res.blob();
  const fallback = await fetch(imageUrl);
  if (!fallback.ok) throw new Error('โหลดไฟล์รูปไม่สำเร็จ');
  return fallback.blob();
}

async function copyChatImageToClipboard(imageUrl) {
  if (!imageUrl) return;
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    showToast('เบราว์เซอร์นี้ไม่รองรับคัดลอกรูปตรง กรุณากด "⬇️ บันทึกรูป" แทน');
    return;
  }
  try {
    showToast('กำลังคัดลอกรูปลงคลิปบอร์ด...');
    const blob = await fetchSameOriginImageBlob(imageUrl);
    let pngBlob = blob;
    if (blob.type !== 'image/png') {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      pngBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('แปลงรูปไม่สำเร็จ'))), 'image/png');
      });
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    showToast('คัดลอกรูปแล้ว! กด Cmd/Ctrl+V วางส่งหัวหน้าได้เลย 📋');
  } catch (err) {
    showToast(`คัดลอกรูปไม่สำเร็จ: ${err.message} (ลองกด "⬇️ บันทึกรูป" แทน)`);
  }
}

async function scanQrFromImageUrl(imageUrl) {
  if (typeof window.BarcodeDetector !== 'function') {
    return { supported: false, qrRaw: '' };
  }
  try {
    const blob = await fetchSameOriginImageBlob(imageUrl);
    const bitmap = await createImageBitmap(blob);
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const results = await detector.detect(bitmap);
    bitmap.close?.();
    const first = (results || []).find((r) => r && r.rawValue);
    return { supported: true, qrRaw: first ? String(first.rawValue).trim() : '' };
  } catch {
    return { supported: true, qrRaw: '' };
  }
}

function renderLightboxCurrentItem() {
  const items = Array.isArray(state.lightboxItems) ? state.lightboxItems : [];
  const total = items.length;
  const idx = Math.max(0, Math.min(total - 1, Number(state.lightboxIndex || 0)));
  state.lightboxIndex = idx;
  const active = items[idx] || { url: state.lightboxUrl, caption: '' };
  state.lightboxUrl = active.url;
  state.lightboxZoom = 1;
  state.lightboxRotate = 0;

  els.lightboxImg.src = active.url;
  applyLightboxTransform();

  const hasMulti = total > 1;
  if (els.lightboxCounterPill) {
    els.lightboxCounterPill.classList.toggle('hidden', !hasMulti);
    if (hasMulti) els.lightboxCounterPill.textContent = `${idx + 1} / ${total}`;
  }
  if (els.lightboxCaptionText) {
    const cap = String(active.caption || '').trim();
    els.lightboxCaptionText.classList.toggle('hidden', !cap);
    els.lightboxCaptionText.textContent = cap;
    els.lightboxCaptionText.title = cap;
  }
  if (els.lightboxPrevBtn) {
    els.lightboxPrevBtn.classList.toggle('hidden', !hasMulti);
    els.lightboxPrevBtn.disabled = idx <= 0;
  }
  if (els.lightboxNextBtn) {
    els.lightboxNextBtn.classList.toggle('hidden', !hasMulti);
    els.lightboxNextBtn.disabled = idx >= total - 1;
  }
  if (els.lightboxThumbStrip) {
    els.lightboxThumbStrip.classList.toggle('hidden', !hasMulti);
    if (hasMulti) {
      const nodes = items.map((it, i) => {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `lb-thumb-btn${i === idx ? ' active' : ''}`;
        tb.title = it.caption || `รูปที่ ${i + 1}`;
        tb.setAttribute('aria-label', `ดูรูปที่ ${i + 1}`);
        const im = document.createElement('img');
        im.src = it.url;
        im.alt = `รูปที่ ${i + 1}`;
        im.loading = 'lazy';
        tb.append(im);
        tb.addEventListener('click', () => {
          state.lightboxIndex = i;
          renderLightboxCurrentItem();
        });
        return tb;
      });
      els.lightboxThumbStrip.replaceChildren(...nodes);
      const activeBtn = els.lightboxThumbStrip.querySelector('.lb-thumb-btn.active');
      activeBtn?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    } else {
      els.lightboxThumbStrip.replaceChildren();
    }
  }
}

function stepLightbox(delta) {
  const items = Array.isArray(state.lightboxItems) ? state.lightboxItems : [];
  if (items.length <= 1) return;
  const next = state.lightboxIndex + delta;
  if (next < 0 || next >= items.length) return;
  state.lightboxIndex = next;
  renderLightboxCurrentItem();
}

function openLightbox(imageUrl, { allowSubmitSlip = false, items = null, index = 0 } = {}) {
  const normalizedItems = Array.isArray(items) && items.length > 0
    ? items
    : [{ url: imageUrl, caption: '' }];
  let startIdx = Number.isInteger(index) ? index : 0;
  if (startIdx < 0 || startIdx >= normalizedItems.length) {
    const found = normalizedItems.findIndex((it) => it.url === imageUrl);
    startIdx = found >= 0 ? found : 0;
  }
  state.lightboxItems = normalizedItems;
  state.lightboxIndex = startIdx;
  state.lightboxUrl = normalizedItems[startIdx]?.url || imageUrl;

  if (els.lightboxSendSlipBtn) {
    els.lightboxSendSlipBtn.classList.toggle('hidden', !(allowSubmitSlip && state.activeConversation));
  }
  renderLightboxCurrentItem();
  if (!els.lightboxDialog.open) {
    els.lightboxDialog.showModal();
  }
}

// -----------------------------------------------------------------------------
// 5. Per-Shop Quick Replies + Hover Preview + `/` Slash Command Picker
// -----------------------------------------------------------------------------
function getQuickRepliesForActiveShop() {
  const activeChannelId = state.activeConversation?.channel_id || null;
  return state.quickReplies.filter((qr) => !qr.channel_id || qr.channel_id === activeChannelId);
}

function showQuickReplyPreview(qr) {
  els.qrPreviewTitle.replaceChildren();
  if (qr.shop_code) {
    const tag = document.createElement('span');
    tag.className = 'qr-shop-tag';
    tag.textContent = qr.shop_code;
    els.qrPreviewTitle.append(tag);
  }
  els.qrPreviewTitle.append(document.createTextNode(`${qr.shortcut} · ${qr.title}`));

  if (qr.media_url) {
    els.qrPreviewImg.src = qr.media_url;
    els.qrPreviewImg.classList.remove('hidden');
  } else {
    els.qrPreviewImg.classList.add('hidden');
    els.qrPreviewImg.removeAttribute('src');
  }

  if (qr.content_text) {
    els.qrPreviewText.textContent = qr.content_text;
    els.qrPreviewText.classList.remove('hidden');
  } else {
    els.qrPreviewText.classList.add('hidden');
  }
  els.qrPreviewPopover.classList.remove('hidden');
}

function hideQuickReplyPreview() {
  els.qrPreviewPopover.classList.add('hidden');
}

function parseQuickButtonsText(raw) {
  return String(raw || '')
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 13);
}

function countAtomicBubbles(items) {
  let n = 0;
  for (const item of items || []) {
    if (item?.mediaUrl) n += 1;
    if (String(item?.text || '').trim()) n += 1;
  }
  return n;
}

let bundleCountdownInterval = null;
let bundleCountdownRemaining = 0;
let bundleTargetConvId = null;

function getOrgBundleConfig() {
  const enabled = Boolean(state.workspace?.bundle_enter_enabled);
  const delaySec = Math.max(0, Math.min(30, Number(state.workspace?.bundle_delay_sec || 0) || 0));
  return {
    enabled,
    delaySec,
    mode: !enabled ? 'off' : delaySec > 0 ? 'auto' : 'double_enter',
  };
}

function isBundleEnterModeEnabled() {
  return getOrgBundleConfig().enabled;
}

function stopBundleCountdown() {
  if (bundleCountdownInterval) {
    clearInterval(bundleCountdownInterval);
    bundleCountdownInterval = null;
  }
  bundleCountdownRemaining = 0;
}

function startOrResetBundleCountdown() {
  const cfg = getOrgBundleConfig();
  if (cfg.mode !== 'auto' || (state.pendingQueuedBubbles || []).length === 0) {
    stopBundleCountdown();
    return;
  }
  bundleCountdownRemaining = cfg.delaySec;
  if (!bundleCountdownInterval) {
    bundleCountdownInterval = setInterval(() => {
      if ((state.pendingQueuedBubbles || []).length === 0) {
        stopBundleCountdown();
        renderPendingBundleBar();
        return;
      }
      // Pause countdown while admin is actively typing the next bubble
      if (els.replyInput && els.replyInput.value.trim().length > 0) {
        bundleCountdownRemaining = cfg.delaySec;
        renderPendingBundleBar();
        return;
      }
      bundleCountdownRemaining -= 1;
      if (bundleCountdownRemaining <= 0) {
        stopBundleCountdown();
        flushPendingBundleNow({ includeComposer: false });
      } else {
        renderPendingBundleBar();
      }
    }, 1000);
  }
}

function applyOutgoingReplyToActiveChat(convId, sent) {
  if (!sent || state.activeConversationId !== convId) return;
  const incomingList = Array.isArray(sent.messages) && sent.messages.length > 0
    ? sent.messages
    : sent.message
      ? [sent.message]
      : [];
  if (incomingList.length > 0) {
    const existingIds = new Set((state.activeMessages || []).map((m) => m.id));
    let added = false;
    for (const msg of incomingList) {
      if (msg && !existingIds.has(msg.id)) {
        state.activeMessages.push(msg);
        existingIds.add(msg.id);
        added = true;
      }
    }
    if (added) {
      state.forceScrollBottom = true;
    }
  }
  if (sent.conversation) {
    renderActiveChat(sent.conversation);
  } else if (state.activeConversation) {
    renderActiveChat(state.activeConversation);
  }
}

async function flushPendingBundleNow({ includeComposer = true, targetConvId = null } = {}) {
  stopBundleCountdown();
  const convId = targetConvId || bundleTargetConvId || state.activeConversationId;
  if (!convId) return;

  const text = includeComposer ? els.replyInput.value.trim() : '';
  const pendingImgs = includeComposer ? [...(state.pendingImages || [])] : [];
  const queuedBubbles = [...(state.pendingQueuedBubbles || [])];
  const quickButtons = [...(state.pendingQuickButtons || [])];
  if (!text && pendingImgs.length === 0 && queuedBubbles.length === 0) return;

  const allBubbles = [...queuedBubbles];
  for (const imgObj of pendingImgs) {
    if (imgObj?.url) {
      allBubbles.push({ text: '', mediaUrl: imgObj.url });
    }
  }
  if (text) {
    allBubbles.push({ text, mediaUrl: null });
  }
  const singleImgOnly = queuedBubbles.length === 0 && quickButtons.length === 0 && pendingImgs.length <= 1 && !(pendingImgs.length === 1 && text);
  const useBundle = !singleImgOnly;

  // Clear queue atomically before async network call
  if (includeComposer) {
    els.replyInput.value = '';
    state.pendingImages = [];
    renderPendingImage();
  }
  state.pendingQueuedBubbles = [];
  state.pendingQuickButtons = [];
  bundleTargetConvId = null;
  renderPendingBundleBar();
  hideSlashMenu();
  clearTimeout(typingIdleTimer);
  reportPresence({ conversationId: convId, isTyping: false });

  try {
    const sent = await api(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify(
        useBundle
          ? {
              text,
              agentId: state.currentAgentId,
              bubbles: allBubbles,
              quickReplyButtons: quickButtons,
            }
          : {
              text,
              agentId: state.currentAgentId,
              messageType: pendingImgs.length === 1 ? 'image' : 'text',
              mediaUrl: pendingImgs.length === 1 ? pendingImgs[0].url : null,
            }
      ),
    });
    applyOutgoingReplyToActiveChat(convId, sent);
    await loadConversations();
    showToast(
      allBubbles.length > 1
        ? `ส่งครบ ${allBubbles.length} บอลลูนใน 1 คูปองฟรีเรียบร้อย! 🎉`
        : 'ส่งข้อความสำเร็จ — ย้ายไปกล่อง "ตอบแล้ว"'
    );
  } catch (err) {
    // Restore into active composer if still on the same conversation
    if (state.activeConversationId === convId) {
      if (includeComposer) {
        els.replyInput.value = text;
        state.pendingImages = pendingImgs;
        renderPendingImage();
      }
      state.pendingQueuedBubbles = queuedBubbles;
      state.pendingQuickButtons = quickButtons;
      bundleTargetConvId = convId;
      renderPendingBundleBar();
    }
    showToast(`ส่งไม่สำเร็จ: ${err.message}`);
  }
}

function syncComposerBundleModeUI() {
  const cfg = getOrgBundleConfig();
  const queued = state.pendingQueuedBubbles || [];
  const queuedAtomic = countAtomicBubbles(queued);
  const currentAtomic = (state.pendingImages?.length || 0) + (els.replyInput?.value.trim() ? 1 : 0);
  const totalAtomic = Math.min(5, queuedAtomic + currentAtomic);

  if (els.flushPendingBundleNowBtn) {
    els.flushPendingBundleNowBtn.classList.toggle('hidden', queued.length === 0);
  }

  if (els.replyInput) {
    if (cfg.mode === 'auto') {
      els.replyInput.placeholder = queued.length > 0
        ? `พิมพ์บอลลูนถัดไปเพื่อมัดรวมฟรี (หรือกด Enter / ส่งทันที) — กำลังส่งใน ${bundleCountdownRemaining || cfg.delaySec} วิ`
        : `พิมพ์ข้อความตามปกติ (โหมดมัดรวมอัตโนมัติ ${cfg.delaySec} วิ · สูงสุด 5 บอลลูนใน 1 คูปองฟรี)`;
    } else if (cfg.mode === 'double_enter') {
      els.replyInput.placeholder = queued.length > 0
        ? `พิมพ์บอลลูนถัดไป หรือกด Enter อีกครั้งเพื่อส่งทั้ง ${queuedAtomic} บอลลูนทันที 🚀`
        : 'พิมพ์ข้อความ... (กด Enter เพิ่มบอลลูน · กด Enter 2 ทีเพื่อส่งฟรี · Shift+Enter ขึ้นบรรทัดใหม่)';
    } else {
      els.replyInput.placeholder = 'พิมพ์ข้อความตอบลูกค้า, พิมพ์ / เพื่อเลือกตอบด่วน, หรือวางรูปด้วย Ctrl+V';
    }
  }
  if (els.sendReplyBtn) {
    const imgCount = state.pendingImages?.length || 0;
    els.sendReplyBtn.textContent = queued.length > 0 || totalAtomic > 1
      ? `ส่ง ${totalAtomic || queuedAtomic} บอลลูน`
      : imgCount === 1
        ? 'ส่งรูปภาพ'
        : 'ส่งข้อความ';
  }
}

function renderPendingBundleBar() {
  if (!els.pendingBundleBar) return;
  const queued = state.pendingQueuedBubbles || [];
  const qbs = state.pendingQuickButtons || [];
  if (queued.length === 0 && qbs.length === 0) {
    stopBundleCountdown();
    els.pendingBundleBar.classList.add('hidden');
    els.pendingBundleItems?.replaceChildren();
    els.pendingQuickButtonsWrap?.classList.add('hidden');
    els.pendingQuickButtonsWrap?.replaceChildren();
    syncComposerBundleModeUI();
    return;
  }

  els.pendingBundleBar.classList.remove('hidden');
  const cfg = getOrgBundleConfig();
  const currentAtomic = (state.pendingImages?.length || 0) + (els.replyInput?.value.trim() ? 1 : 0);
  const queuedAtomic = countAtomicBubbles(queued);
  const totalAtomic = Math.min(5, queuedAtomic + currentAtomic);
  if (els.pendingBundleTitle) {
    if (queued.length > 0 && cfg.mode === 'auto') {
      const typingPause = els.replyInput && els.replyInput.value.trim().length > 0;
      els.pendingBundleTitle.textContent = typingPause
        ? `📦 รอมัดรวมฟรี (${totalAtomic || queuedAtomic}/5 บอลลูน · หยุดนับเวลาขณะกำลังพิมพ์...)`
        : `⏳ กำลังส่งรวมฟรีใน ${bundleCountdownRemaining || cfg.delaySec} วิ... (${queuedAtomic}/5 บอลลูน)`;
    } else if (queued.length > 0) {
      els.pendingBundleTitle.textContent = cfg.mode === 'double_enter'
        ? `📦 มัดรวมส่งฟรี (${totalAtomic || queuedAtomic}/5 บอลลูน · กด Enter ตอนช่องว่างเพื่อส่งทั้งหมด 🚀)`
        : `📦 มัดรวมส่งใน 1 คูปองฟรี (${totalAtomic || queuedAtomic}/5 บอลลูน — พิมพ์เพิ่มด้านล่างแล้วกดส่งทีเดียว)`;
    } else {
      els.pendingBundleTitle.textContent = `⚡ แนบปุ่มให้ลูกค้ากดท้ายข้อความ (${qbs.length} ปุ่ม — ลูกค้ากดแล้วได้คูปองตอบฟรีใหม่ทันที)`;
    }
  }

  if (els.pendingBundleItems) {
    const chips = queued.map((b, idx) => {
      const row = document.createElement('div');
      row.className = 'bundle-item-chip';
      const left = document.createElement('div');
      left.className = 'bundle-item-left';
      const num = document.createElement('strong');
      num.style.color = '#059669';
      num.textContent = `#${idx + 1}`;
      left.append(num);
      if (b.mediaUrl) {
        const img = document.createElement('img');
        img.src = b.mediaUrl;
        img.alt = 'รูปในชุดส่ง';
        left.append(img);
      }
      const txt = document.createElement('span');
      txt.className = 'bundle-item-text';
      txt.textContent = b.text || '[รูปภาพ]';
      left.append(txt);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'icon-btn';
      rm.style.fontSize = '15px';
      rm.title = 'ลบออกจากชุดส่ง';
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        state.pendingQueuedBubbles.splice(idx, 1);
        renderPendingBundleBar();
      });

      row.append(left, rm);
      return row;
    });
    els.pendingBundleItems.replaceChildren(...chips);
  }

  if (els.pendingQuickButtonsWrap) {
    if (qbs.length === 0) {
      els.pendingQuickButtonsWrap.classList.add('hidden');
      els.pendingQuickButtonsWrap.replaceChildren();
    } else {
      els.pendingQuickButtonsWrap.classList.remove('hidden');
      const label = document.createElement('span');
      label.style.cssText = 'font-size:11px;font-weight:700;color:#1e40af;';
      label.textContent = '⚡ ปุ่มลูกค้ากด:';
      const tags = qbs.map((btnLabel, idx) => {
        const pill = document.createElement('span');
        pill.className = 'qb-pill-tag';
        pill.append(document.createTextNode(btnLabel));
        const x = document.createElement('button');
        x.type = 'button';
        x.textContent = '×';
        x.title = 'ลบปุ่มนี้';
        x.addEventListener('click', () => {
          state.pendingQuickButtons.splice(idx, 1);
          renderPendingBundleBar();
        });
        pill.append(x);
        return pill;
      });
      els.pendingQuickButtonsWrap.replaceChildren(label, ...tags);
    }
  }
  syncComposerBundleModeUI();
}

function renderQrModalQuickButtonsPreview() {
  if (!els.qrQuickButtonsPreview || !els.qrQuickButtonsInput) return;
  const list = parseQuickButtonsText(els.qrQuickButtonsInput.value);
  if (list.length === 0) {
    els.qrQuickButtonsPreview.classList.add('hidden');
    els.qrQuickButtonsPreview.replaceChildren();
    return;
  }
  els.qrQuickButtonsPreview.classList.remove('hidden');
  const label = document.createElement('span');
  label.style.cssText = 'font-size:11px;color:#64748b;';
  label.textContent = `พรีวิวปุ่ม (${list.length}/13):`;
  const pills = list.map((txt) => {
    const sp = document.createElement('span');
    sp.className = 'qb-pill-tag';
    sp.textContent = txt.slice(0, 20);
    return sp;
  });
  els.qrQuickButtonsPreview.replaceChildren(label, ...pills);
}

function renderQrModalExtraBubbles() {
  if (!els.qrExtraBubblesList) return;
  const list = state.qrModalExtraBubbles || [];
  if (els.addQrExtraBubbleBtn) {
    els.addQrExtraBubbleBtn.disabled = list.length >= 4;
  }
  if (list.length === 0) {
    els.qrExtraBubblesList.replaceChildren();
    return;
  }
  const nodes = list.map((b, idx) => {
    const row = document.createElement('div');
    row.className = 'qr-extra-bubble-row';

    const head = document.createElement('div');
    head.className = 'qr-extra-bubble-head';
    const title = document.createElement('span');
    title.textContent = `บอลลูนที่ ${idx + 2}`;
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn btn-danger compact';
    rmBtn.textContent = '× ลบ';
    rmBtn.addEventListener('click', () => {
      state.qrModalExtraBubbles.splice(idx, 1);
      renderQrModalExtraBubbles();
    });
    head.append(title, rmBtn);

    const ta = document.createElement('textarea');
    ta.rows = 2;
    ta.className = 'text-input';
    ta.placeholder = `ข้อความบอลลูนที่ ${idx + 2} (ไม่บังคับถ้าแนบรูป)...`;
    ta.value = b.text || '';
    ta.addEventListener('input', () => {
      b.text = ta.value;
    });

    const imgRow = document.createElement('div');
    imgRow.className = 'qr-image-picker';
    const fInput = document.createElement('input');
    fInput.type = 'file';
    fInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
    fInput.className = 'hidden';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn btn-secondary compact';
    upBtn.textContent = b.mediaUrl ? '🖼 เปลี่ยนรูป' : '📎 แนบรูป';
    upBtn.addEventListener('click', () => fInput.click());

    fInput.addEventListener('change', async () => {
      const file = fInput.files?.[0];
      fInput.value = '';
      if (!file) return;
      try {
        upBtn.disabled = true;
        upBtn.textContent = '⏳ กำลังอัปโหลด...';
        const dataUrl = await fileToDataUrl(file);
        const uploaded = await api('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        b.mediaUrl = uploaded.url;
        renderQrModalExtraBubbles();
      } catch (err) {
        showToast(`อัปโหลดรูปไม่สำเร็จ: ${err.message}`);
        upBtn.disabled = false;
        upBtn.textContent = b.mediaUrl ? '🖼 เปลี่ยนรูป' : '📎 แนบรูป';
      }
    });

    imgRow.append(fInput, upBtn);
    if (b.mediaUrl) {
      const thumb = document.createElement('img');
      thumb.src = b.mediaUrl;
      thumb.alt = 'รูปประกอบบอลลูน';
      thumb.style.cssText = 'width:34px;height:34px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;';
      const rmImg = document.createElement('button');
      rmImg.type = 'button';
      rmImg.className = 'btn btn-secondary compact';
      rmImg.textContent = '× ลบรูป';
      rmImg.addEventListener('click', () => {
        b.mediaUrl = null;
        renderQrModalExtraBubbles();
      });
      imgRow.append(thumb, rmImg);
    }

    row.append(head, ta, imgRow);
    return row;
  });
  els.qrExtraBubblesList.replaceChildren(...nodes);
}

function insertQuickReply(qr, { replaceSlash = false } = {}) {
  const extraList = Array.isArray(qr.extra_bubbles) ? qr.extra_bubbles.filter((b) => b && (b.text || b.mediaUrl)) : [];
  const qrButtons = Array.isArray(qr.line_quick_replies) ? qr.line_quick_replies.filter(Boolean) : [];

  if (extraList.length > 0) {
    // Multi-bubble Quick Reply: put bubbles 1..(N-1) into queued bundle bar, put last bubble into live composer
    const allItems = [];
    if (qr.content_text || qr.media_url) {
      allItems.push({ text: qr.content_text || '', mediaUrl: qr.media_url || null });
    }
    for (const eb of extraList) {
      allItems.push({ text: eb.text || '', mediaUrl: eb.mediaUrl || null });
    }
    const leading = allItems.slice(0, -1);
    const last = allItems[allItems.length - 1];
    state.pendingQueuedBubbles = leading;
    els.replyInput.value = last?.text || '';
    if (last?.mediaUrl) {
      state.pendingImages = [{ url: last.mediaUrl, filename: `รูปจาก ${qr.shortcut} (${qr.title})` }];
    } else {
      state.pendingImages = [];
    }
    renderPendingImage();
  } else {
    const current = els.replyInput.value;
    if (qr.content_text) {
      if (replaceSlash || !current.trim()) {
        els.replyInput.value = qr.content_text;
      } else {
        const sep = current.endsWith('\n') || current.endsWith(' ') ? '' : '\n';
        els.replyInput.value = `${current}${sep}${qr.content_text}`;
      }
    } else if (replaceSlash) {
      els.replyInput.value = '';
    }

    if (qr.media_url) {
      const queuedAtomic = countAtomicBubbles(state.pendingQueuedBubbles || []);
      if (queuedAtomic + (state.pendingImages || []).length < MAX_PENDING_IMAGES) {
        state.pendingImages.push({
          url: qr.media_url,
          filename: `รูปจาก ${qr.shortcut} (${qr.title})`,
        });
      }
      renderPendingImage();
    }
  }

  if (qrButtons.length > 0) {
    state.pendingQuickButtons = [...qrButtons];
  }
  renderPendingBundleBar();

  hideSlashMenu();
  hideQuickReplyPreview();
  els.replyInput.focus();
}

function updateQrModalLivePreview() {
  const text = els.qrContentInput.value.trim();
  if (state.qrModalImage?.url) {
    els.qrModalPreviewImg.src = state.qrModalImage.url;
    els.qrModalPreviewImg.classList.remove('hidden');
    els.qrImageStatus.textContent = state.qrModalImage.filename;
    els.qrRemoveImageBtn.classList.remove('hidden');
  } else {
    els.qrModalPreviewImg.classList.add('hidden');
    els.qrModalPreviewImg.removeAttribute('src');
    els.qrImageStatus.textContent = 'ยังไม่ได้แนบรูป';
    els.qrRemoveImageBtn.classList.add('hidden');
  }

  if (text) {
    els.qrModalPreviewText.textContent = text;
    els.qrModalPreviewText.classList.remove('placeholder', 'hidden');
  } else if (state.qrModalImage?.url) {
    els.qrModalPreviewText.classList.add('hidden');
  } else {
    els.qrModalPreviewText.textContent = 'พิมพ์ข้อความด้านบนเพื่อดูพรีวิว...';
    els.qrModalPreviewText.classList.remove('hidden');
    els.qrModalPreviewText.classList.add('placeholder');
  }
}

async function handleQrModalImageFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('รองรับเฉพาะไฟล์รูปภาพ (PNG, JPG, WEBP, GIF)');
    return;
  }
  try {
    els.qrImageStatus.textContent = 'กำลังอัปโหลด...';
    const dataUrl = await fileToDataUrl(file);
    const uploaded = await api('/api/uploads', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
    state.qrModalImage = {
      url: uploaded.url,
      filename: file.name || 'รูปภาพจากคลิปบอร์ด',
    };
    updateQrModalLivePreview();
  } catch (err) {
    els.qrImageStatus.textContent = 'อัปโหลดไม่สำเร็จ';
    showToast(`อัปโหลดรูปไม่สำเร็จ: ${err.message}`);
  }
}

function openQuickReplyEditor(qr = null) {
  state.editingQrId = qr ? qr.id : null;
  if (qr) {
    els.qrModalHeading.textContent = `แก้ไขข้อความตอบด่วน (${qr.shortcut})`;
    els.qrSubmitBtn.textContent = 'บันทึกการแก้ไข';
    els.qrChannelSelect.value = qr.channel_id || '';
    els.qrShortcutInput.value = qr.shortcut || '';
    els.qrTitleInput.value = qr.title || '';
    els.qrContentInput.value = qr.content_text || '';
    state.qrModalImage = qr.media_url ? { url: qr.media_url, filename: 'รูปภาพที่แนบไว้' } : null;
    state.qrModalExtraBubbles = Array.isArray(qr.extra_bubbles)
      ? qr.extra_bubbles.map((b) => ({ text: b.text || '', mediaUrl: b.mediaUrl || null }))
      : [];
    if (els.qrQuickButtonsInput) {
      els.qrQuickButtonsInput.value = Array.isArray(qr.line_quick_replies) ? qr.line_quick_replies.join(', ') : '';
    }
  } else {
    els.qrModalHeading.textContent = 'เพิ่มข้อความตอบด่วน (Quick Reply)';
    els.qrSubmitBtn.textContent = 'บันทึกข้อความตอบด่วน';
    els.addQuickReplyForm.reset();
    els.qrChannelSelect.value = state.activeConversation?.channel_id || '';
    state.qrModalImage = null;
    state.qrModalExtraBubbles = [];
    if (els.qrQuickButtonsInput) els.qrQuickButtonsInput.value = '';
  }
  renderQrModalExtraBubbles();
  renderQrModalQuickButtonsPreview();
  updateQrModalLivePreview();
  els.addQuickReplyDialog.showModal();
}

function renderManageQuickRepliesList() {
  const scope = els.qrManageScopeSelect.value;
  const list = scope === 'active' ? getQuickRepliesForActiveShop() : state.quickReplies;

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '20px';
    empty.style.textAlign = 'center';
    empty.style.color = '#64748b';
    empty.style.fontSize = '13px';
    empty.textContent = 'ยังไม่มีข้อความตอบด่วนในกลุ่มนี้';
    els.qrManageList.replaceChildren(empty);
    return;
  }

  const nodes = list.map((qr) => {
    const row = document.createElement('div');
    row.className = 'qr-manage-item';

    if (qr.media_url) {
      const img = document.createElement('img');
      img.className = 'qr-manage-thumb';
      img.src = qr.media_url;
      img.alt = qr.title;
      row.append(img);
    }

    const info = document.createElement('div');
    info.className = 'qr-manage-info';

    const head = document.createElement('div');
    head.className = 'qr-manage-head';
    const scopeTag = document.createElement('span');
    if (qr.shop_code) {
      scopeTag.className = 'qr-shop-tag';
      scopeTag.textContent = `${qr.platform === 'line' ? 'LINE' : 'FB'} ${qr.shop_code}`;
    } else {
      scopeTag.className = 'qr-global-tag';
      scopeTag.textContent = 'ใช้ทุกร้าน';
    }
    const sc = document.createElement('span');
    sc.className = 'slash-shortcut';
    sc.textContent = qr.shortcut;
    const title = document.createElement('strong');
    title.textContent = qr.title;
    head.append(scopeTag, sc, title);

    const text = document.createElement('div');
    text.className = 'qr-manage-text';
    text.textContent = qr.content_text || '(ส่งเฉพาะรูปภาพ)';

    info.append(head, text);

    const actions = document.createElement('div');
    actions.className = 'qr-manage-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary compact';
    editBtn.textContent = 'แก้ไข';
    editBtn.addEventListener('click', () => openQuickReplyEditor(qr));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger compact';
    deleteBtn.textContent = 'ลบ';
    deleteBtn.addEventListener('click', async () => {
      try {
        await api(`/api/quick-replies/${qr.id}`, { method: 'DELETE' });
        state.quickReplies = state.quickReplies.filter((item) => item.id !== qr.id);
        renderQuickReplies();
        renderManageQuickRepliesList();
        showToast(`ลบข้อความตอบด่วน ${qr.shortcut} เรียบร้อย`);
      } catch (err) {
        showToast(`ลบไม่สำเร็จ: ${err.message}`);
      }
    });

    actions.append(editBtn, deleteBtn);
    row.append(info, actions);
    return row;
  });

  els.qrManageList.replaceChildren(...nodes);
}

function renderQuickReplies() {
  const list = getQuickRepliesForActiveShop();
  els.quickReplyBar.replaceChildren(
    ...list.map((qr) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qr-btn';
      if (qr.shop_code) {
        const tag = document.createElement('span');
        tag.className = 'qr-shop-tag';
        tag.textContent = qr.shop_code;
        btn.append(tag);
      }
      const prefix = qr.media_url ? '🖼 ' : '';
      btn.append(document.createTextNode(`${prefix}${qr.shortcut} ${qr.title}`));
      const extraCount = Array.isArray(qr.extra_bubbles) ? qr.extra_bubbles.length : 0;
      const qbCount = Array.isArray(qr.line_quick_replies) ? qr.line_quick_replies.length : 0;
      if (extraCount > 0) {
        const bTag = document.createElement('span');
        bTag.className = 'qr-chip-meta-badge';
        bTag.textContent = `×${extraCount + 1}`;
        bTag.title = `ส่งพร้อมกัน ${extraCount + 1} บอลลูนใน 1 คูปองฟรี`;
        btn.append(bTag);
      }
      if (qbCount > 0) {
        const qTag = document.createElement('span');
        qTag.className = 'qr-chip-meta-badge';
        qTag.style.background = '#dbeafe';
        qTag.style.color = '#1d4ed8';
        qTag.textContent = `⚡${qbCount}`;
        qTag.title = `แนบปุ่มให้ลูกค้ากด ${qbCount} ปุ่ม`;
        btn.append(qTag);
      }
      if (qr.content_text) {
        const snippet = document.createElement('span');
        snippet.className = 'qr-btn-snippet';
        snippet.textContent = `· ${qr.content_text}`;
        btn.append(snippet);
      }
      btn.addEventListener('mouseenter', () => showQuickReplyPreview(qr));
      btn.addEventListener('focus', () => showQuickReplyPreview(qr));
      btn.addEventListener('mouseleave', hideQuickReplyPreview);
      btn.addEventListener('blur', hideQuickReplyPreview);
      btn.addEventListener('click', () => insertQuickReply(qr, { replaceSlash: false }));
      return btn;
    })
  );
}

function updateSlashMenu() {
  const val = els.replyInput.value;
  // Trigger when textarea starts with `/` and has no whitespace yet (or matches `/word`)
  const match = val.match(/^\/([^\s]*)$/);
  if (!match || !state.activeConversationId) {
    hideSlashMenu();
    return;
  }

  const query = match[1].toLowerCase();
  const candidates = getQuickRepliesForActiveShop().filter((qr) => {
    return (
      qr.shortcut.toLowerCase().includes(query) ||
      qr.title.toLowerCase().includes(query) ||
      qr.content_text.toLowerCase().includes(query)
    );
  });

  if (candidates.length === 0) {
    hideSlashMenu();
    return;
  }

  state.slashMatches = candidates;
  state.slashSelectedIndex = Math.min(state.slashSelectedIndex, candidates.length - 1);
  renderSlashMenu();
}

function renderSlashMenu() {
  const nodes = state.slashMatches.map((qr, idx) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `slash-item${idx === state.slashSelectedIndex ? ' active' : ''}`;
    item.setAttribute('role', 'option');

    const top = document.createElement('div');
    top.className = 'slash-item-top';

    if (qr.shop_code) {
      const tag = document.createElement('span');
      tag.className = 'qr-shop-tag';
      tag.textContent = qr.shop_code;
      top.append(tag);
    }

    const sc = document.createElement('span');
    sc.className = 'slash-shortcut';
    sc.textContent = qr.shortcut;

    const title = document.createElement('span');
    title.className = 'slash-title';
    title.textContent = qr.title;

    top.append(sc, title);

    const preview = document.createElement('div');
    preview.className = 'slash-preview';
    preview.textContent = qr.content_text;

    const row = document.createElement('div');
    row.className = 'slash-item-row';

    if (qr.media_url) {
      const thumb = document.createElement('img');
      thumb.className = 'slash-thumb';
      thumb.src = qr.media_url;
      thumb.alt = qr.title;
      row.append(thumb);
    }

    const contentWrap = document.createElement('div');
    contentWrap.className = 'slash-item-content';
    contentWrap.append(top, preview);
    row.append(contentWrap);

    item.append(row);
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      applySlashSelection(idx);
    });
    return item;
  });

  els.slashMenu.replaceChildren(...nodes);
  els.slashMenu.classList.remove('hidden');
}

function applySlashSelection(index = state.slashSelectedIndex) {
  const chosen = state.slashMatches[index];
  if (!chosen) return;
  insertQuickReply(chosen, { replaceSlash: true });
}

const FB_EMOJI_STICKERS = [
  { id: 'fb_like', emoji: '👍', label: 'ถูกใจ', bg: '#eff6ff', accent: '#1877f2' },
  { id: 'fb_thanks', emoji: '🙏', label: 'ขอบคุณค่ะ/ครับ', bg: '#fef2f2', accent: '#e11d48' },
  { id: 'fb_love', emoji: '❤️', label: 'ยินดีมากครับ', bg: '#fff1f2', accent: '#f43f5e' },
  { id: 'fb_ok', emoji: '✅', label: 'รับออเดอร์แล้ว', bg: '#ecfdf5', accent: '#059669' },
  { id: 'fb_ship', emoji: '🚚', label: 'กำลังจัดส่ง', bg: '#eff6ff', accent: '#2563eb' },
  { id: 'fb_wait', emoji: '⏳', label: 'รอสักครู่นะครับ', bg: '#fffbeb', accent: '#d97706' },
  { id: 'fb_gift', emoji: '🎁', label: 'โปรพิเศษ', bg: '#f5f3ff', accent: '#7c3aed' },
  { id: 'fb_sorry', emoji: '🙇', label: 'ขออภัยด้วยครับ', bg: '#f8fafc', accent: '#475569' },
];

const LINE_STICKER_PACKS = [
  {
    id: 'fb_emoji',
    label: '👍 FB / ฮิต',
    kind: 'fb',
  },
  {
    id: 'custom',
    label: '⭐ ของร้าน',
    kind: 'custom',
  },
  {
    id: '11537',
    label: 'Brown',
    kind: 'line',
    stickers: ['52002734', '52002735', '52002736', '52002737', '52002738', '52002739', '52002740', '52002744'],
  },
  {
    id: '446',
    label: 'Moon',
    kind: 'line',
    stickers: ['1988', '1989', '1990', '1991', '1992', '1993', '1994', '1995'],
  },
  {
    id: '789',
    label: 'Friends',
    kind: 'line',
    stickers: ['10855', '10856', '10857', '10858', '10859', '10860', '10861', '10863'],
  },
];
let activeStickerPackId = '11537';
const uploadedEmojiStickerCache = new Map();

async function renderEmojiStickerToUploadedUrl(item) {
  if (uploadedEmojiStickerCache.has(item.id)) {
    return uploadedEmojiStickerCache.get(item.id);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Rounded sticker card
  ctx.fillStyle = item.bg;
  ctx.beginPath();
  ctx.roundRect(14, 14, 228, 228, 44);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = item.accent;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '116px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText(item.emoji, 128, 108);

  ctx.fillStyle = item.accent;
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(item.label, 128, 198);

  const dataUrl = canvas.toDataURL('image/png');
  const uploaded = await api('/api/uploads', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  uploadedEmojiStickerCache.set(item.id, uploaded.url);
  return uploaded.url;
}

function renderStickerPicker() {
  const activePack = LINE_STICKER_PACKS.find((p) => p.id === activeStickerPackId) || LINE_STICKER_PACKS[0];
  els.stickerPackTabs.replaceChildren(
    ...LINE_STICKER_PACKS.map((pack) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const extraCls = pack.kind === 'fb' ? ' fb-tab' : pack.kind === 'custom' ? ' custom-tab' : '';
      btn.className = `sticker-pack-tab${extraCls}${pack.id === activePack.id ? ' active' : ''}`;
      btn.textContent = pack.label;
      btn.addEventListener('click', () => {
        activeStickerPackId = pack.id;
        renderStickerPicker();
      });
      return btn;
    })
  );

  if (activePack.kind === 'fb') {
    els.stickerGrid.replaceChildren(
      ...FB_EMOJI_STICKERS.map((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sticker-item-btn sticker-emoji-card';
        btn.style.background = item.bg;
        btn.title = `ส่งสติกเกอร์ "${item.label}"`;
        const ico = document.createElement('span');
        ico.className = 'stk-ico';
        ico.textContent = item.emoji;
        const lbl = document.createElement('span');
        lbl.className = 'stk-lbl';
        lbl.style.color = item.accent;
        lbl.textContent = item.label;
        btn.append(ico, lbl);
        btn.addEventListener('click', async () => {
          if (!state.activeConversationId) return;
          els.stickerPickerPopover.classList.add('hidden');
          try {
            const targetConvId = state.activeConversationId;
            const mediaUrl = await renderEmojiStickerToUploadedUrl(item);
            const sent = await api(`/api/conversations/${targetConvId}/messages`, {
              method: 'POST',
              body: JSON.stringify({ messageType: 'sticker', mediaUrl }),
            });
            applyOutgoingReplyToActiveChat(targetConvId, sent);
            await loadConversations();
            showToast(`ส่งสติกเกอร์ "${item.label}" เรียบร้อยแล้ว`);
          } catch (err) {
            showToast(`ส่งสติกเกอร์ไม่สำเร็จ: ${err.message}`);
          }
        });
        return btn;
      })
    );
    return;
  }

  if (activePack.kind === 'custom') {
    if (!state.customStickers || state.customStickers.length === 0) {
      const empty = document.createElement('div');
      empty.style.gridColumn = '1 / -1';
      empty.style.padding = '18px 8px';
      empty.style.textAlign = 'center';
      empty.style.fontSize = '12px';
      empty.style.color = '#64748b';
      empty.textContent = 'ยังไม่มีสติกเกอร์ของร้าน กดปุ่ม "+ เพิ่มสติกเกอร์ร้าน" ด้านล่างเพื่ออัปโหลดได้เลย';
      els.stickerGrid.replaceChildren(empty);
      return;
    }
    els.stickerGrid.replaceChildren(
      ...state.customStickers.map((stk) => {
        const wrap = document.createElement('div');
        wrap.className = 'sticker-custom-wrap';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sticker-item-btn';
        btn.style.width = '100%';
        btn.title = stk.label || 'ส่งสติกเกอร์ของร้าน';
        const img = document.createElement('img');
        img.src = stk.media_url;
        img.alt = stk.label || 'สติกเกอร์ร้าน';
        img.loading = 'lazy';
        btn.append(img);
        btn.addEventListener('click', async () => {
          if (!state.activeConversationId) return;
          els.stickerPickerPopover.classList.add('hidden');
          try {
            const targetConvId = state.activeConversationId;
            const sent = await api(`/api/conversations/${targetConvId}/messages`, {
              method: 'POST',
              body: JSON.stringify({ messageType: 'sticker', mediaUrl: stk.media_url }),
            });
            applyOutgoingReplyToActiveChat(targetConvId, sent);
            await loadConversations();
            showToast('ส่งสติกเกอร์ของร้านเรียบร้อยแล้ว');
          } catch (err) {
            showToast(`ส่งสติกเกอร์ไม่สำเร็จ: ${err.message}`);
          }
        });

        const delX = document.createElement('button');
        delX.type = 'button';
        delX.className = 'sticker-del-x';
        delX.textContent = '×';
        delX.title = 'ลบสติกเกอร์นี้';
        delX.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await api(`/api/stickers/${stk.id}`, { method: 'DELETE' });
            state.customStickers = state.customStickers.filter((s) => s.id !== stk.id);
            renderStickerPicker();
            showToast('ลบสติกเกอร์แล้ว');
          } catch (err) {
            showToast(err.message);
          }
        });

        wrap.append(btn, delX);
        return wrap;
      })
    );
    return;
  }

  els.stickerGrid.replaceChildren(
    ...activePack.stickers.map((sid) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sticker-item-btn';
      btn.title = `ส่งสติกเกอร์ #${sid}`;
      const img = document.createElement('img');
      img.src = `https://stickershop.line-scdn.net/stickershop/v1/sticker/${sid}/android/sticker.png`;
      img.alt = `สติกเกอร์ ${sid}`;
      img.loading = 'lazy';
      btn.append(img);
      btn.addEventListener('click', async () => {
        if (!state.activeConversationId) return;
        els.stickerPickerPopover.classList.add('hidden');
        try {
          const targetConvId = state.activeConversationId;
          const sent = await api(`/api/conversations/${targetConvId}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              messageType: 'sticker',
              stickerPackageId: activePack.id,
              stickerId: sid,
            }),
          });
          applyOutgoingReplyToActiveChat(targetConvId, sent);
          await loadConversations();
          showToast('ส่งสติกเกอร์เรียบร้อยแล้ว');
        } catch (err) {
          showToast(`ส่งสติกเกอร์ไม่สำเร็จ: ${err.message}`);
        }
      });
      return btn;
    })
  );
}

function hideSlashMenu() {
  state.slashMatches = [];
  state.slashSelectedIndex = 0;
  els.slashMenu.classList.add('hidden');
}

// -----------------------------------------------------------------------------
// Formatting & Core Renderers
// -----------------------------------------------------------------------------
function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  return isToday ? timeFormatter.format(d) : dateTimeFormatter.format(d);
}

function updateBadge(el, count) {
  el.textContent = String(count);
  el.classList.toggle('hidden', count <= 0);
}

function renderChannels() {
  const lineChannels = state.channels.filter((c) => c.platform === 'line');
  const fbChannels = state.channels.filter((c) => c.platform === 'facebook');

  const lineUnread = lineChannels.reduce((acc, c) => acc + Number(c.unread_count || 0), 0);
  const fbUnread = fbChannels.reduce((acc, c) => acc + Number(c.unread_count || 0), 0);
  const totalUnread = lineUnread + fbUnread;

  updateBadge(els.totalUnreadBadge, totalUnread);
  updateBadge(els.lineUnreadBadge, lineUnread);
  updateBadge(els.fbUnreadBadge, fbUnread);
  updateBadge(els.lineGroupUnreadBadge, lineUnread);
  updateBadge(els.fbGroupUnreadBadge, fbUnread);
  updateBadge(els.miniTotalDot, totalUnread);
  updateBadge(els.miniLineDot, lineUnread);
  updateBadge(els.miniFbDot, fbUnread);
  if (els.lineChannelCount) els.lineChannelCount.textContent = String(lineChannels.length);
  if (els.fbChannelCount) els.fbChannelCount.textContent = String(fbChannels.length);
  updateTabTitle(totalUnread);

  els.lineNotifyCount.textContent = String(lineUnread);
  els.fbNotifyCount.textContent = String(fbUnread);
  els.lineNotifyBtn.classList.toggle('hidden', lineUnread <= 0);
  els.fbNotifyBtn.classList.toggle('hidden', fbUnread <= 0);
  els.unreadAlertBar.classList.toggle('hidden', lineUnread <= 0 && fbUnread <= 0);

  els.lineChannelList.replaceChildren(...lineChannels.map(createChannelButton));
  els.fbChannelList.replaceChildren(...fbChannels.map(createChannelButton));

  // Populate simulator & quick reply channel selectors
  const channelOptions = state.channels.map((ch) => {
    const opt = document.createElement('option');
    opt.value = ch.id;
    opt.textContent = `[${ch.platform.toUpperCase()} ${ch.shop_code}] ${ch.name}`;
    return opt;
  });
  els.simChannelSelect.replaceChildren(...channelOptions);

  const globalOpt = document.createElement('option');
  globalOpt.value = '';
  globalOpt.textContent = 'ใช้ได้ทุกร้าน (Global)';
  els.qrChannelSelect.replaceChildren(
    globalOpt,
    ...state.channels.map((ch) => {
      const opt = document.createElement('option');
      opt.value = ch.id;
      opt.textContent = `เฉพาะร้าน [${ch.platform.toUpperCase()} ${ch.shop_code}] ${ch.name}`;
      return opt;
    })
  );
}

function createChannelButton(ch) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `nav-item nav-sub-item${ch.is_active === false ? ' paused' : ''}`;
  if (state.filter.channelId === ch.id) btn.classList.add('active');

  const label = document.createElement('span');
  const dotBtn = document.createElement('span');
  dotBtn.className = 'ch-color-dot-btn';
  dotBtn.setAttribute('role', 'button');
  dotBtn.setAttribute('tabindex', '0');
  dotBtn.title = '🎨 คลิกเพื่อเปลี่ยนสีร้านนี้ (ปรับสี Inbox เฉพาะหน้าจอของคุณ)';
  dotBtn.setAttribute('aria-label', `เปลี่ยนสีร้าน ${ch.shop_code}`);
  const dot = document.createElement('span');
  dot.className = `dot ${ch.platform}`;
  const effectiveColor = getChannelThemeColor(ch.id, ch.theme_color);
  if (effectiveColor) {
    dot.style.background = effectiveColor;
  }
  dotBtn.appendChild(dot);

  const openPicker = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openSidebarShopColorPopover(ch, dotBtn);
  };
  dotBtn.addEventListener('click', openPicker);
  dotBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') openPicker(e);
  });

  const pauseSuffix = ch.is_active === false ? ' (พัก)' : '';
  label.append(dotBtn, `${ch.shop_code} · ${ch.name.replace(/^ร้าน |^เพจ /, '')}${pauseSuffix}`);

  const rightIndicator = document.createElement('span');
  rightIndicator.className = 'conv-notify-indicator';

  const paletteHint = document.createElement('span');
  paletteHint.className = 'ch-color-quick-icon';
  paletteHint.setAttribute('role', 'button');
  paletteHint.title = '🎨 เปลี่ยนสีร้านนี้ (เฉพาะหน้าจอของคุณ)';
  paletteHint.textContent = '🎨';
  paletteHint.addEventListener('click', openPicker);
  rightIndicator.append(paletteHint);

  if (ch.unread_count > 0) {
    const pulseDot = document.createElement('span');
    pulseDot.className = `notify-dot ${ch.platform}`;
    pulseDot.title = ch.platform === 'line' ? 'มีข้อความใหม่จาก LINE' : 'มีข้อความใหม่จาก Facebook';
    const badge = document.createElement('span');
    badge.className = `badge ${ch.platform}`;
    badge.textContent = String(ch.unread_count);
    rightIndicator.append(pulseDot, badge);
  }

  btn.append(label, rightIndicator);
  btn.addEventListener('click', () => {
    closeAllWorkspacePages({ skipSync: true });
    state.filter.platform = ch.platform;
    state.filter.channelId = ch.id;
    syncTopNavActive();
    renderChannels();
    loadConversations();
  });
  return btn;
}

function getWorkspacePagePairs() {
  return [
    { dialog: els.dashboardDialog, btn: els.openDashboardBtn, mini: els.miniDashboardBtn },
    { dialog: els.teamBoardDialog, btn: els.openTeamBoardBtn, mini: els.miniTeamBoardBtn },
    { dialog: els.crmDialog, btn: els.openCrmBtn, mini: els.miniCrmBtn },
    { dialog: els.auditLogDialog, btn: els.openAuditLogBtn, mini: els.miniAuditLogBtn },
    { dialog: els.agentsDialog, btn: els.openAgentsBtn, mini: els.miniAgentsBtn },
    { dialog: els.saasAdminDialog, btn: els.openSaasAdminBtn, mini: els.miniSaasBtn },
    { dialog: els.campaignsDialog, btn: els.openCampaignsBtn, mini: els.miniCampaignsBtn },
    { dialog: els.manageChannelsDialog, btn: els.openManageChannelsBtn, mini: els.miniManageChannelsBtn },
    { dialog: els.serverStatusDialog, btn: els.openServerStatusBtn, mini: els.miniServerStatusBtn },
  ];
}

function getActiveWorkspacePage() {
  return getWorkspacePagePairs().find((p) => p.dialog?.open)?.dialog || null;
}

function closeAllWorkspacePages({ skipSync = false } = {}) {
  for (const p of getWorkspacePagePairs()) {
    if (p.dialog?.open) p.dialog.close();
    p.btn?.classList.remove('active');
    p.mini?.classList.remove('active');
  }
  if (!skipSync) syncTopNavActive();
}

function openWorkspacePage(dialogEl, activeBtn = null) {
  if (!dialogEl) return;
  closeAllWorkspacePages({ skipSync: true });
  document.querySelectorAll('.nav-item[data-filter-platform], .mini-rail-btn[data-filter-platform], #lineChannelList .nav-item, #fbChannelList .nav-item').forEach((b) => {
    b.classList.remove('active');
  });
  if (!dialogEl.open) {
    if (typeof dialogEl.show === 'function') dialogEl.show();
    else dialogEl.setAttribute('open', '');
  }
  const pair = getWorkspacePagePairs().find((p) => p.dialog === dialogEl);
  (activeBtn || pair?.btn)?.classList.add('active');
  pair?.mini?.classList.add('active');
}

function syncTopNavActive() {
  document.querySelectorAll('.nav-item[data-filter-platform], .mini-rail-btn[data-filter-platform]').forEach((btn) => {
    const matchPlatform = btn.dataset.filterPlatform === state.filter.platform;
    const matchChannel = state.filter.channelId === 'all';
    btn.classList.toggle('active', matchPlatform && matchChannel);
  });
}

function filterChannelsForCurrentUser(channels) {
  if (!state.currentUser || hasUserPerm(state.currentUser, 'can_see_all_channels')) return channels;
  const allowed = new Set(state.currentUser.channel_ids || []);
  return channels.filter((c) => allowed.has(c.id));
}

function hasUserPerm(user, permKey) {
  if (!user) return false;
  return Boolean(user.is_super_admin || user.permissions?.[permKey]);
}

const ALL_AREA_DEPT = 'ALL_AREA';

function isAllAreaDept(val) {
  return String(val || '').trim().toLowerCase() === 'all_area';
}

function formatDepartmentLabel(val, { long = false } = {}) {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (isAllAreaDept(clean)) return long ? '🌐 All Area (เรียกใช้ได้ทุกทีม)' : '🌐 All Area';
  return clean;
}

function renderCurrentUserCard() {
  const u = state.currentUser;
  if (!u) return;
  els.userAvatarBadge.textContent = (u.display_name || '?').slice(0, 2);
  els.userAvatarBadge.style.background = u.avatar_color || '#2563eb';
  els.userDisplayName.textContent = u.display_name;
  const deptPart = u.department ? ` · ${formatDepartmentLabel(u.department)}` : '';
  const roleTitle = u.role_name || (u.role === 'agent' ? 'แอดมิน' : u.role.toUpperCase());
  const seesAll = hasUserPerm(u, 'can_see_all_channels');
  const roleLabel = u.is_super_admin
    ? 'Tier 0 · เจ้าของระบบ'
    : seesAll
      ? `${roleTitle}${deptPart} · เห็นทุกร้าน`
      : `${roleTitle}${deptPart} · ${(u.channel_ids || []).length} ร้าน`;
  els.userRoleLabel.textContent = roleLabel;

  const isMgr = Boolean(u.is_manager);
  const isSuper = Boolean(u.is_super_admin);
  const canDash = hasUserPerm(u, 'can_view_dashboard');
  const canBoard = hasUserPerm(u, 'can_manage_team_board');
  const canCh = hasUserPerm(u, 'can_manage_channels');
  const canAg = hasUserPerm(u, 'can_manage_agents');
  const canCamp = hasUserPerm(u, 'can_manage_campaigns');
  const canAudit = hasUserPerm(u, 'can_view_audit_logs');
  const canSoidao = hasUserPerm(u, 'can_use_soidao');

  els.openDashboardBtn.classList.toggle('hidden', !canDash);
  els.openSaasAdminBtn.classList.toggle('hidden', !isSuper);
  if (els.openAuditLogBtn) els.openAuditLogBtn.classList.toggle('hidden', !canAudit);
  if (els.miniAuditLogBtn) els.miniAuditLogBtn.classList.toggle('hidden', !canAudit);
  if (els.openSoidaoBtn) els.openSoidaoBtn.classList.toggle('hidden', !canSoidao);
  if (els.miniSoidaoBtn) els.miniSoidaoBtn.classList.toggle('hidden', !canSoidao);
  if (els.chatSoidaoBtn) els.chatSoidaoBtn.classList.toggle('hidden', !canSoidao);
  if (els.miniDashboardBtn) els.miniDashboardBtn.classList.toggle('hidden', !canDash);
  const canOpenTeamMenu = canAg || getClientAgentRank(u) >= 2;
  const canViewServerStatus = getClientAgentRank(u) >= 2 || canCh || canAg || canDash;
  if (els.openServerStatusBtn) els.openServerStatusBtn.classList.toggle('hidden', !canViewServerStatus);
  if (els.miniServerStatusBtn) els.miniServerStatusBtn.classList.toggle('hidden', !canViewServerStatus);
  if (els.miniAgentsBtn) els.miniAgentsBtn.classList.toggle('hidden', !canOpenTeamMenu);
  if (els.miniSaasBtn) els.miniSaasBtn.classList.toggle('hidden', !isSuper);
  if (els.miniManageChannelsBtn) els.miniManageChannelsBtn.classList.toggle('hidden', !canCh);
  if (els.toggleNewTaskBtn) els.toggleNewTaskBtn.classList.toggle('hidden', !canBoard);
  if (els.toggleNewAnnBtn) els.toggleNewAnnBtn.classList.toggle('hidden', !canBoard);
  els.openAgentsBtn.classList.toggle('hidden', !canOpenTeamMenu);
  if (els.aiVerifyPanelWrap) {
    els.aiVerifyPanelWrap.classList.toggle('hidden', !state.workspace?.ai_enabled);
  }
  if (els.openChangePwBtn) {
    els.openChangePwBtn.textContent = u.totp_enabled ? '🛡 2FA' : '🔑 รหัส';
    els.openChangePwBtn.title = u.totp_enabled
      ? 'เปิดใช้งาน 2FA อยู่แล้ว · คลิกเพื่อตั้งค่าความปลอดภัยหรือเปลี่ยนรหัสผ่าน'
      : 'เปลี่ยนรหัสผ่านและเปิดใช้งาน 2FA (Google Authenticator)';
    els.openChangePwBtn.classList.toggle('btn-2fa-active', Boolean(u.totp_enabled));
  }
  if (els.settingsMenuGroup) els.settingsMenuGroup.classList.toggle('hidden', !canCh);
  els.openManageChannelsBtn.classList.toggle('hidden', !canCh);
  els.openAddChannelBtn.classList.toggle('hidden', !canCh);
  els.toggleNewCampBtn.classList.toggle('hidden', !canCamp);
  els.uploadXlsBtn.classList.toggle('hidden', !canCamp);
  els.importPastedCodesBtn.classList.toggle('hidden', !canCamp);
  els.pasteCodesInput.classList.toggle('hidden', !canCamp);
  els.runManualFallbackBtn.classList.toggle('hidden', !isMgr && !canCamp);

  renderWorkspaceHeader();
}

function renderWorkspaceHeader() {
  const ws = state.workspace;
  if (ws) {
    els.wsBadgeName.textContent = ws.name;
    els.wsBadgePlan.textContent = (ws.plan_code || 'starter').toUpperCase();
    els.wsBadgePlan.className = `plan-badge ${ws.plan_code || 'starter'}`;
    els.workspaceBadgeBar.classList.remove('hidden');
  } else {
    els.workspaceBadgeBar.classList.add('hidden');
  }

  const isSuper = Boolean(state.currentUser?.is_super_admin);
  if (isSuper && Array.isArray(state.workspaces) && state.workspaces.length > 0) {
    els.workspaceSwitcher.replaceChildren(
      ...state.workspaces.map((w) => {
        const opt = document.createElement('option');
        opt.value = w.id;
        opt.textContent = `🏢 ${w.name} (${w.channel_count}/${w.max_channels} ร้าน)`;
        return opt;
      })
    );
    if (ws) els.workspaceSwitcher.value = ws.id;
    els.workspaceSwitcher.classList.remove('hidden');
  } else {
    els.workspaceSwitcher.classList.add('hidden');
  }

  // Enforce Support Mode Banner when Super Admin inspects a client workspace
  const inSupportMode = Boolean(isSuper && ws && ws.id !== 'ws_default');
  if (els.supportModeBanner) {
    els.supportModeBanner.classList.toggle('hidden', !inSupportMode);
    if (inSupportMode) {
      els.supportModeText.textContent = `👁 โหมด Support: กำลังเข้าดูองค์กร "${ws.name}" (ระวังเผลอส่งข้อความหาลูกค้าของร้านนี้)`;
    }
  }

  // Enforce AI Pro Subscription Gate in UI
  const aiAllowed = !ws || ws.ai_enabled !== false;
  els.aiUpsellBox.classList.toggle('hidden', aiAllowed);
  els.runAiVerifyBtn.classList.toggle('hidden', !aiAllowed);
  if (!aiAllowed) {
    els.mockAiScenarioSelect.classList.add('hidden');
  }
  syncComposerBundleModeUI();
}

function applyEnvironmentMode() {
  const prod = Boolean(state.isProduction);
  if (els.loginDemoBox) els.loginDemoBox.classList.toggle('hidden', prod);
  if (els.openSimulatorBtn) els.openSimulatorBtn.classList.toggle('hidden', prod);
  if (els.chatEmptyHint) els.chatEmptyHint.classList.toggle('hidden', prod);
}

function renderAgents() {
  const unassignedOpt = document.createElement('option');
  unassignedOpt.value = '';
  unassignedOpt.textContent = 'ผู้รับผิดชอบ: ยังไม่ระบุ';
  els.assignAgentSelect.replaceChildren(
    unassignedOpt,
    ...state.agents.map((ag) => {
      const opt = document.createElement('option');
      opt.value = ag.id;
      opt.textContent = `ผู้รับผิดชอบ: ${ag.display_name}`;
      return opt;
    })
  );
}

// -----------------------------------------------------------------------------
// 7. Team & Per-Shop RBAC Management UI (Supervisor / Admin Only)
// -----------------------------------------------------------------------------
const PERMISSION_MATRIX_GROUPS = [
  {
    id: 'soidao',
    title: '🌟 สอยดาว & กิจกรรม',
    items: [
      { key: 'can_use_soidao', label: '🌟 เช็ค & เติมเครดิตสอยดาว', shortLabel: 'สอยดาว', desc: 'ค้นหารหัส ล็อกเคส ยืนยันเติมเครดิต และดูรายงานกระทบยอด' },
      { key: 'can_soidao_import', label: '📥 นำเข้าไฟล์ยอดสอยดาว (Import)', shortLabel: 'Import สอยดาว', desc: 'เข้าแท็บอัปโหลดไฟล์ยอด/เติมส่วนต่าง และดูประวัติการนำเข้า' },
      { key: 'can_soidao_void', label: '❌ ยกเลิกรหัส / คืนดาวสอยดาว (Void)', shortLabel: 'Void สอยดาว', desc: 'กดยกเลิกรหัสเคลมและคืนดาวให้ลูกค้า' },
      { key: 'can_manage_campaigns', label: '🎁 จัดการกิจกรรม & โค้ด (.xls)', shortLabel: 'กิจกรรม & โค้ด', desc: 'สร้างแคมเปญ อัปโหลด/นำเข้าโค้ดรางวัล' },
    ],
  },
  {
    id: 'shops',
    title: '💬 แชท & ร้านค้า',
    items: [
      { key: 'can_see_all_channels', label: '🏪 เห็นแชททุกร้านในองค์กร', shortLabel: 'เห็นทุกร้าน', desc: 'เห็นแชททุกร้านโดยอัตโนมัติ (ถ้าปิดจะเห็นเฉพาะร้านที่กำหนด)' },
      { key: 'can_manage_channels', label: '⚙ ตั้งค่า / พัก / ปรับสีร้านค้า', shortLabel: 'ตั้งค่าร้านค้า', desc: 'เพิ่ม-ลบช่องทาง พัก Webhook และตั้งค่าสีประจำร้าน' },
    ],
  },
  {
    id: 'analytics',
    title: '📊 รายงาน & ตรวจสอบ',
    items: [
      { key: 'can_view_dashboard', label: '📊 ดูหน้า Dashboard สถิติ', shortLabel: 'Dashboard', desc: 'ดูยอดแชท SLA เวลาตอบเฉลี่ย และส่งออก CSV' },
      { key: 'can_view_audit_logs', label: '📜 ดูประวัติการทำงาน (Audit Log)', shortLabel: 'Audit Log', desc: 'ตรวจสอบประวัติการทำรายการและปรับสิทธิ์ย้อนหลัง' },
    ],
  },
  {
    id: 'team',
    title: '👥 ทีมงาน & ประกาศ',
    items: [
      { key: 'can_manage_team_board', label: '📋 แจกจ่ายงาน & โพสต์ประกาศทีม', shortLabel: 'ประกาศ & งาน', desc: 'โพสต์ประกาศ สั่งงาน และติดตามการรับทราบของทีม' },
      { key: 'can_manage_agents', label: '👥 จัดการทีม / Role / ฝ่าย', shortLabel: 'จัดการทีม', desc: 'เพิ่ม-แก้ไขบัญชีแอดมิน ปรับ Role และกำหนดสิทธิ์' },
    ],
  },
];

const ROLE_PERMISSION_DEFS = PERMISSION_MATRIX_GROUPS.flatMap((g) => g.items);

const PERMISSION_DEFS = ROLE_PERMISSION_DEFS;

function deriveClientRoleLegacy(perms = {}) {
  const p = perms || {};
  if (p.can_manage_agents && p.can_manage_channels && p.can_see_all_channels) return 'owner';
  if (p.can_manage_agents || p.can_manage_channels || p.can_view_dashboard || p.can_manage_team_board || p.can_view_audit_logs) return 'supervisor';
  return 'agent';
}

function getEffectiveRolePerm(roleObj, permKey, overrideMap = null) {
  if (overrideMap && typeof overrideMap[permKey] === 'boolean') return overrideMap[permKey];
  const p = roleObj?.permissions || {};
  if (typeof p[permKey] === 'boolean') return p[permKey];
  if (permKey === 'can_use_soidao') return true;
  const legacy = deriveClientRoleLegacy(p);
  return legacy === 'owner' || legacy === 'supervisor';
}

function renderPermCheckboxes(containerEl, selectedPerms = {}, defs = PERMISSION_DEFS) {
  if (!containerEl) return;
  const nodes = defs.map((p) => {
    const label = document.createElement('label');
    label.className = 'shop-checkbox-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = p.key;
    cb.checked = Boolean(selectedPerms?.[p.key]);
    label.append(cb, document.createTextNode(p.label));
    return label;
  });
  containerEl.replaceChildren(...nodes);
}

function readPermCheckboxes(containerEl, { includeFalse = false } = {}) {
  const out = {};
  if (!containerEl) return out;
  containerEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    if (includeFalse) {
      out[cb.value] = Boolean(cb.checked);
    } else if (cb.checked) {
      out[cb.value] = true;
    }
  });
  return out;
}

function populateAgentRoleSelect(selectedRoleId = null) {
  if (!els.agRoleSelect) return;
  const roles = state.roles || [];
  if (roles.length === 0) return;
  const opts = roles.map((r) => {
    const opt = document.createElement('option');
    opt.value = r.id;
    const tag = r.permissions?.can_see_all_channels ? 'เห็นทุกร้าน' : 'แยกร้าน';
    opt.textContent = `${r.name} (${tag})`;
    return opt;
  });
  els.agRoleSelect.replaceChildren(...opts);
  if (selectedRoleId && roles.some((r) => r.id === selectedRoleId)) {
    els.agRoleSelect.value = selectedRoleId;
  } else {
    // Default to the last/staff role if creating new user
    const staffRole = roles.find((r) => !r.permissions?.can_see_all_channels) || roles[roles.length - 1];
    if (staffRole) els.agRoleSelect.value = staffRole.id;
  }
}

function populateAgentDepartmentSelect(selectedDept = '') {
  if (!els.agDeptSelect) return;
  const depts = getKnownDepartments().filter((d) => !isAllAreaDept(d));
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '— ไม่ระบุฝ่าย —';
  const allAreaOpt = document.createElement('option');
  allAreaOpt.value = ALL_AREA_DEPT;
  allAreaOpt.textContent = '🌐 All Area (เรียกใช้ได้ทุกทีม)';
  const opts = depts.map((name) => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = `🏢 ${name}`;
    return opt;
  });
  // If agent has a legacy department name not in managed list, keep it selectable so it doesn't vanish
  if (selectedDept && !isAllAreaDept(selectedDept) && !depts.some((d) => d.toLowerCase() === selectedDept.toLowerCase())) {
    const legacyOpt = document.createElement('option');
    legacyOpt.value = selectedDept;
    legacyOpt.textContent = `🏢 ${selectedDept}`;
    opts.push(legacyOpt);
  }
  els.agDeptSelect.replaceChildren(noneOpt, allAreaOpt, ...opts);
  els.agDeptSelect.value = isAllAreaDept(selectedDept) ? ALL_AREA_DEPT : (selectedDept || '');
}

function getAssignableWorkspaceChannels() {
  return (state.workspaceChannels && state.workspaceChannels.length > 0)
    ? state.workspaceChannels
    : (state.channels || []);
}

function renderAgentShopCheckboxes(selectedIds = []) {
  const sel = new Set(selectedIds);
  const nodes = getAssignableWorkspaceChannels().map((ch) => {
    const label = document.createElement('label');
    label.className = 'shop-checkbox-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = ch.id;
    cb.checked = sel.has(ch.id);
    const dot = document.createElement('span');
    dot.className = `dot ${ch.platform}`;
    label.append(cb, dot, `${ch.platform === 'line' ? 'LINE' : 'FB'} ${ch.shop_code}`);
    return label;
  });
  els.agShopCheckboxes.replaceChildren(...nodes);
}

function renderAgentPermMatrix() {
  if (!els.agPermMatrixSection || !els.agPermMatrixContainer) return;
  const isSuperTarget = Boolean(els.agRoleSelect?.disabled);
  const actorRank = getClientAgentRank(state.currentUser);
  const canEditPerUserMatrix = !isSuperTarget && actorRank >= 2;
  els.agPermMatrixSection.classList.toggle('hidden', !canEditPerUserMatrix);
  if (!canEditPerUserMatrix) return;

  const selectedRole = (state.roles || []).find((r) => r.id === els.agRoleSelect?.value) || null;
  const draft = state.agentPermOverridesDraft || {};
  let overrideCount = 0;

  const groupNodes = PERMISSION_MATRIX_GROUPS.map((grp) => {
    const visibleItems = grp.items.filter((item) => item.key !== 'can_see_all_channels');
    if (visibleItems.length === 0) return null;

    const gWrap = document.createElement('div');
    gWrap.className = 'ag-pm-group';
    const gTitle = document.createElement('div');
    gTitle.className = 'ag-pm-group-title';
    gTitle.textContent = grp.title;
    gWrap.append(gTitle);

    for (const item of visibleItems) {
      const roleDefault = getEffectiveRolePerm(selectedRole, item.key);
      const curVal = draft[item.key] === true ? true : draft[item.key] === false ? false : null;
      if (curVal !== null) overrideCount += 1;

      const row = document.createElement('div');
      row.className = `ag-pm-row${curVal !== null ? ' is-overridden' : ''}`;

      const lbl = document.createElement('div');
      lbl.className = 'ag-pm-row-label';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = item.label;
      const defPill = document.createElement('span');
      defPill.className = `ag-pm-role-default${roleDefault ? ' on' : ''}`;
      defPill.textContent = `Role: ${roleDefault ? 'เปิด' : 'ปิด'}`;
      lbl.append(titleSpan, defPill);

      const actorHasPerm = hasUserPerm(state.currentUser, item.key);
      const tri = document.createElement('div');
      tri.className = 'ag-pm-tri';

      const options = [
        { val: null, cls: 'inherit', text: 'ตาม Role', title: `ใช้ค่าตาม Role (${roleDefault ? 'เปิด' : 'ปิด'})`, disabled: false },
        {
          val: true,
          cls: 'allow',
          text: '✅ เปิดพิเศษ',
          title: actorHasPerm ? 'บังคับเปิดสิทธิ์นี้เฉพาะบุคคลนี้' : 'คุณไม่มีสิทธิ์นี้ จึงไม่สามารถมอบให้ผู้อื่นได้',
          disabled: !actorHasPerm && curVal !== true,
        },
        { val: false, cls: 'deny', text: '🚫 ปิด', title: 'บังคับปิดสิทธิ์นี้เฉพาะบุคคลนี้', disabled: false },
      ];

      for (const opt of options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `ag-pm-tri-btn ${opt.cls}${curVal === opt.val ? ' active' : ''}`;
        b.textContent = opt.text;
        b.title = opt.title;
        b.disabled = opt.disabled;
        b.addEventListener('click', () => {
          state.agentPermOverridesDraft[item.key] = opt.val;
          renderAgentPermMatrix();
        });
        tri.append(b);
      }

      row.append(lbl, tri);
      gWrap.append(row);
    }

    return gWrap;
  }).filter(Boolean);

  els.agPermMatrixContainer.replaceChildren(...groupNodes);
  if (els.agPermOverrideCount) {
    els.agPermOverrideCount.textContent = `ปรับเฉพาะคน ${overrideCount} ข้อ`;
    els.agPermOverrideCount.classList.toggle('hidden', overrideCount === 0);
  }
}

function toggleAgentShopsVisibility(syncFromRole = false) {
  const selectedRole = (state.roles || []).find((r) => r.id === els.agRoleSelect.value);
  if (syncFromRole && els.agShopScopeSelect) {
    const roleSeesAll = Boolean(selectedRole?.permissions?.can_see_all_channels);
    els.agShopScopeSelect.value = roleSeesAll ? 'all' : 'selected';
  }
  const isSuperTarget = Boolean(els.agRoleSelect.disabled);
  els.agShopsSection.classList.toggle('hidden', isSuperTarget);
  if (els.agShopCheckboxes && els.agShopScopeSelect) {
    els.agShopCheckboxes.classList.toggle('hidden', els.agShopScopeSelect.value === 'all');
  }
  renderAgentPermMatrix();
}

function setAssignShopsScopeUI(scope) {
  state.assignShopsScope = scope === 'all' ? 'all' : 'selected';
  els.assignShopsScopeAllBtn?.classList.toggle('active', state.assignShopsScope === 'all');
  els.assignShopsScopeSelBtn?.classList.toggle('active', state.assignShopsScope === 'selected');
  els.assignShopsGridWrap?.classList.toggle('hidden', state.assignShopsScope === 'all');
  els.assignShopsAllHint?.classList.toggle('hidden', state.assignShopsScope !== 'all');
}

function openAssignShopsModal(ag) {
  if (!ag || !els.assignShopsDialog) return;
  state.assignShopsTargetId = ag.id;
  if (els.assignShopsTitle) els.assignShopsTitle.textContent = `🏪 เลือกร้านค้าให้: ${ag.display_name}`;
  if (els.assignShopsSub) {
    els.assignShopsSub.textContent = `${ag.email} · กำหนดว่าวันนี้รับผิดชอบร้านไหน (มีผลทันทีแบบ Real-time)`;
  }
  const currentlySeesAll = hasUserPerm(ag, 'can_see_all_channels');
  const sel = new Set(ag.channel_ids || []);
  const nodes = getAssignableWorkspaceChannels().map((ch) => {
    const label = document.createElement('label');
    label.className = 'shop-checkbox-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = ch.id;
    cb.checked = currentlySeesAll ? false : sel.has(ch.id);
    const dot = document.createElement('span');
    dot.className = `dot ${ch.platform}`;
    const nameHint = ch.name && ch.name !== ch.shop_code ? ` (${ch.name})` : '';
    label.append(cb, dot, `${ch.platform === 'line' ? 'LINE' : 'FB'} ${ch.shop_code}${nameHint}`);
    return label;
  });
  els.assignShopsCheckboxes?.replaceChildren(...nodes);
  setAssignShopsScopeUI(currentlySeesAll ? 'all' : 'selected');
  els.assignShopsDialog.showModal();
}

function openAgentEditor(agent = null, presetDepartment = '') {
  state.editingAgentId = agent ? agent.id : null;
  els.agentEditorForm.classList.remove('hidden');
  const isSuper = Boolean(state.currentUser?.is_super_admin);
  els.agPersonalInfoWrap?.classList.toggle('hidden', !isSuper);
  if (agent) {
    els.agentEditorTitle.textContent = `แก้ไขบัญชี: ${agent.display_name}`;
    els.agNameInput.value = agent.display_name;
    els.agEmailInput.value = agent.email;
    els.agEmailInput.disabled = true;
    els.agPasswordInput.value = '';
    els.agPasswordInput.required = false;
    els.agPwHint.textContent = 'ปล่อยว่างถ้าไม่เปลี่ยน';
    populateAgentRoleSelect(agent.role_id);
    els.agRoleSelect.disabled = Boolean(agent.is_super_admin);
    if (els.agFullNameInput) els.agFullNameInput.value = isSuper ? (agent.full_name || '') : '';
    if (els.agBirthDateInput) els.agBirthDateInput.value = isSuper ? (agent.birth_date || '') : '';
    populateAgentDepartmentSelect(agent.department || '');
    renderAgentShopCheckboxes(agent.channel_ids || []);
    if (els.agShopScopeSelect) {
      els.agShopScopeSelect.value = hasUserPerm(agent, 'can_see_all_channels') ? 'all' : 'selected';
    }
    const ownPerms = agent.custom_permissions && typeof agent.custom_permissions === 'object' ? agent.custom_permissions : {};
    state.agentPermOverridesDraft = {};
    for (const def of ROLE_PERMISSION_DEFS) {
      if (def.key === 'can_see_all_channels') continue;
      if (typeof ownPerms[def.key] === 'boolean') {
        state.agentPermOverridesDraft[def.key] = ownPerms[def.key];
      } else {
        state.agentPermOverridesDraft[def.key] = null;
      }
    }
    toggleAgentShopsVisibility(false);
  } else {
    els.agentEditorTitle.textContent = presetDepartment
      ? `เพิ่มแอดมินใหม่เข้าทีม "${presetDepartment}"`
      : 'เพิ่มบัญชีแอดมินใหม่';
    els.agentEditorForm.reset();
    els.agEmailInput.disabled = false;
    els.agRoleSelect.disabled = false;
    els.agPasswordInput.required = true;
    els.agPwHint.textContent = 'อย่างน้อย 6 ตัว';
    populateAgentRoleSelect(null);
    if (els.agFullNameInput) els.agFullNameInput.value = '';
    if (els.agBirthDateInput) els.agBirthDateInput.value = '';
    populateAgentDepartmentSelect(presetDepartment || '');
    renderAgentShopCheckboxes([]);
    state.agentPermOverridesDraft = {};
    toggleAgentShopsVisibility(true);
  }
  els.agentEditorForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function switchAgentsDialogTab(tab) {
  els.agTabStaffBtn?.classList.toggle('active', tab === 'staff');
  els.agTabRolesBtn?.classList.toggle('active', tab === 'roles');
  els.agTabDeptsBtn?.classList.toggle('active', tab === 'departments');
  els.agStaffPanel?.classList.toggle('hidden', tab !== 'staff');
  els.agRolesPanel?.classList.toggle('hidden', tab !== 'roles');
  els.agDeptsPanel?.classList.toggle('hidden', tab !== 'departments');
}

function openRoleEditor(roleObj = null) {
  state.editingRoleId = roleObj ? roleObj.id : null;
  els.roleEditorForm?.classList.remove('hidden');
  if (roleObj) {
    els.roleEditorTitle.textContent = `แก้ไข Role: ${roleObj.name}`;
    els.roleNameInput.value = roleObj.name;
    renderShopColorPicker(els.roleColorPalette, els.roleColorInput, roleObj.color || '#475569');
    const resolvedPerms = {};
    for (const def of ROLE_PERMISSION_DEFS) {
      resolvedPerms[def.key] = getEffectiveRolePerm(roleObj, def.key);
    }
    renderPermCheckboxes(els.rolePermCheckboxes, resolvedPerms, ROLE_PERMISSION_DEFS);
  } else {
    els.roleEditorTitle.textContent = 'สร้าง Role ใหม่';
    els.roleEditorForm.reset();
    renderShopColorPicker(els.roleColorPalette, els.roleColorInput, '#475569');
    renderPermCheckboxes(els.rolePermCheckboxes, { can_use_soidao: true }, ROLE_PERMISSION_DEFS);
  }
  els.roleNameInput?.focus();
}

async function loadRolesManagementList() {
  const data = await api('/api/roles');
  state.roles = data.roles || [];
  state.roleMatrixDraft = {};
  if (els.agTabRolesCount) els.agTabRolesCount.textContent = String(state.roles.length);
  renderRolesList();
}

function getRoleMatrixDirtyCells() {
  const dirty = [];
  for (const roleObj of (state.roles || [])) {
    const draft = state.roleMatrixDraft?.[roleObj.id];
    if (!draft) continue;
    for (const def of ROLE_PERMISSION_DEFS) {
      if (typeof draft[def.key] === 'boolean' && draft[def.key] !== getEffectiveRolePerm(roleObj, def.key)) {
        dirty.push({ roleId: roleObj.id, key: def.key, value: draft[def.key] });
      }
    }
  }
  return dirty;
}

function updateRoleMatrixDirtyBar() {
  const dirty = getRoleMatrixDirtyCells();
  if (els.roleMatrixDirtyBar) {
    els.roleMatrixDirtyBar.classList.toggle('hidden', dirty.length === 0);
  }
  if (els.roleMatrixDirtyLabel) {
    els.roleMatrixDirtyLabel.textContent = `มีการปรับสิทธิ์ ${dirty.length} ช่อง (ยังไม่บันทึก)`;
  }
}

function renderRolesList() {
  if (!els.rolesListContainer) return;
  const roles = state.roles || [];
  const actorRank = getClientAgentRank(state.currentUser);
  const canManageRoles = hasUserPerm(state.currentUser, 'can_manage_agents');

  if (roles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ch-empty-state';
    empty.textContent = 'ยังไม่มี Role ในองค์กรนี้ กด "+ สร้าง Role ใหม่" เพื่อเริ่มต้น';
    els.rolesListContainer.replaceChildren(empty);
    updateRoleMatrixDirtyBar();
    return;
  }

  const table = document.createElement('table');
  table.className = 'pm-matrix-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const permTh = document.createElement('th');
  permTh.className = 'pm-perm-col';
  permTh.textContent = 'สิทธิ์การใช้งาน (Permission)';
  headRow.append(permTh);

  const roleResolvedMap = new Map();
  for (const roleObj of roles) {
    const draft = state.roleMatrixDraft?.[roleObj.id] || {};
    const projected = {};
    for (const def of ROLE_PERMISSION_DEFS) {
      projected[def.key] = getEffectiveRolePerm(roleObj, def.key, draft);
    }
    roleResolvedMap.set(roleObj.id, projected);

    const baseLegacy = deriveClientRoleLegacy(roleObj.permissions || {});
    const projLegacy = deriveClientRoleLegacy(projected);
    const tierText = projLegacy === 'owner' ? 'Tier 1' : projLegacy === 'supervisor' ? 'Tier 2' : 'Tier 3';
    const tierCls = projLegacy === 'owner' ? '' : projLegacy === 'supervisor' ? 't2' : 't3';
    const roleLockedForActor = !canManageRoles || (actorRank < 3 && baseLegacy === 'owner');

    const th = document.createElement('th');
    if (roleObj.color) th.style.borderTop = `3px solid ${roleObj.color}`;

    const wrap = document.createElement('div');
    wrap.className = 'pm-role-col-head';

    const top = document.createElement('div');
    top.className = 'pm-role-col-top';
    const badge = document.createElement('span');
    badge.className = 'dept-chip';
    badge.textContent = `🛡 ${roleObj.name}`;
    if (roleObj.color) {
      badge.style.background = `color-mix(in srgb, ${roleObj.color} 14%, #ffffff)`;
      badge.style.color = roleObj.color;
      badge.style.borderColor = `color-mix(in srgb, ${roleObj.color} 38%, #ffffff)`;
    }
    top.append(badge);

    const meta = document.createElement('div');
    meta.className = 'pm-role-col-meta';
    const tPill = document.createElement('span');
    tPill.className = `pm-tier-pill ${tierCls}`;
    tPill.textContent = tierText;
    const cnt = document.createElement('span');
    cnt.textContent = `${roleObj.member_count || 0} คน`;
    meta.append(tPill, cnt);

    wrap.append(top, meta);

    if (!roleLockedForActor) {
      const acts = document.createElement('div');
      acts.className = 'pm-role-col-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pm-mini-btn';
      editBtn.textContent = '✏️ ชื่อ/สี';
      editBtn.title = `แก้ไขชื่อและสีของ Role "${roleObj.name}"`;
      editBtn.addEventListener('click', () => openRoleEditor(roleObj));
      acts.append(editBtn);

      if ((roleObj.member_count || 0) === 0) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pm-mini-btn danger';
        delBtn.textContent = '🗑';
        delBtn.title = `ลบ Role "${roleObj.name}"`;
        delBtn.addEventListener('click', async () => {
          if (!window.confirm(`ลบ Role "${roleObj.name}" ใช่หรือไม่?`)) return;
          try {
            await api(`/api/roles/${roleObj.id}`, { method: 'DELETE' });
            await loadRolesManagementList();
            showToast(`ลบ Role "${roleObj.name}" เรียบร้อยแล้ว`);
          } catch (err) {
            showToast(`ลบไม่ได้: ${err.message}`);
          }
        });
        acts.append(delBtn);
      }
      wrap.append(acts);
    }

    th.append(wrap);
    headRow.append(th);
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = document.createElement('tbody');
  for (const grp of PERMISSION_MATRIX_GROUPS) {
    const grpRow = document.createElement('tr');
    grpRow.className = 'pm-group-row';
    const grpTd = document.createElement('td');
    grpTd.colSpan = roles.length + 1;
    grpTd.textContent = grp.title;
    grpRow.append(grpTd);
    tbody.append(grpRow);

    for (const item of grp.items) {
      const tr = document.createElement('tr');
      const labelTd = document.createElement('td');
      labelTd.className = 'pm-perm-cell';
      const titleDiv = document.createElement('div');
      titleDiv.className = 'pm-perm-title';
      titleDiv.textContent = item.label;
      const descDiv = document.createElement('div');
      descDiv.className = 'pm-perm-desc';
      descDiv.textContent = item.desc;
      labelTd.append(titleDiv, descDiv);
      tr.append(labelTd);

      const actorHasThisPerm = hasUserPerm(state.currentUser, item.key);

      for (const roleObj of roles) {
        const baseVal = getEffectiveRolePerm(roleObj, item.key);
        const curVal = roleResolvedMap.get(roleObj.id)[item.key];
        const isDirty = curVal !== baseVal;
        const baseLegacy = deriveClientRoleLegacy(roleObj.permissions || {});
        const roleLocked = !canManageRoles || (actorRank < 3 && baseLegacy === 'owner');
        const permLocked = actorRank < 3 && !actorHasThisPerm && !curVal;
        const disabled = roleLocked || permLocked;

        const td = document.createElement('td');
        td.className = `pm-toggle-cell${isDirty ? ' is-dirty' : ''}`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `pm-toggle-btn${curVal ? ' is-on' : ''}${isDirty ? ' is-dirty' : ''}`;
        btn.setAttribute('aria-pressed', curVal ? 'true' : 'false');
        btn.textContent = curVal ? '✓' : '—';
        btn.disabled = disabled;
        btn.title = disabled
          ? (roleLocked ? 'Role ระดับเจ้าขององค์กร (Tier 1) แก้ไขได้เฉพาะ Tier 0–1' : 'คุณไม่ได้ถือสิทธิ์นี้ จึงไม่สามารถเปิดให้ Role อื่นได้')
          : `${roleObj.name} · ${item.shortLabel}: ${curVal ? 'เปิดอยู่ (คลิกเพื่อปิด)' : 'ปิดอยู่ (คลิกเพื่อเปิด)'}`;

        btn.addEventListener('click', () => {
          if (!state.roleMatrixDraft[roleObj.id]) state.roleMatrixDraft[roleObj.id] = {};
          const nextVal = !curVal;
          if (nextVal === baseVal) {
            delete state.roleMatrixDraft[roleObj.id][item.key];
          } else {
            state.roleMatrixDraft[roleObj.id][item.key] = nextVal;
          }
          renderRolesList();
        });

        td.append(btn);
        tr.append(td);
      }

      tbody.append(tr);
    }
  }
  table.append(tbody);

  const tfoot = document.createElement('tfoot');
  const footRow = document.createElement('tr');
  const footLabel = document.createElement('td');
  footLabel.className = 'pm-perm-cell';
  footLabel.textContent = 'สรุปสิทธิ์ที่เปิดใช้งาน';
  footRow.append(footLabel);
  for (const roleObj of roles) {
    const proj = roleResolvedMap.get(roleObj.id);
    const onCount = ROLE_PERMISSION_DEFS.filter((d) => proj[d.key]).length;
    const td = document.createElement('td');
    td.textContent = `${onCount} / ${ROLE_PERMISSION_DEFS.length} สิทธิ์`;
    footRow.append(td);
  }
  tfoot.append(footRow);
  table.append(tfoot);

  els.rolesListContainer.replaceChildren(table);
  updateRoleMatrixDirtyBar();
}

function openDepartmentEditor(dept = null) {
  state.editingDepartmentId = dept ? dept.id : null;
  els.deptEditorForm?.classList.remove('hidden');
  if (dept) {
    els.deptEditorTitle.textContent = `แก้ไขฝ่าย: ${dept.name}`;
    els.deptNameInput.value = dept.name;
    renderShopColorPicker(els.deptColorPalette, els.deptColorInput, dept.color || '#7c3aed');
    renderDeptMemberCheckboxes(dept.member_ids || []);
  } else {
    els.deptEditorTitle.textContent = 'สร้างฝ่าย / แผนกใหม่';
    els.deptEditorForm.reset();
    renderShopColorPicker(els.deptColorPalette, els.deptColorInput, '#7c3aed');
    renderDeptMemberCheckboxes([]);
  }
  els.deptNameInput?.focus();
}

function renderDeptMemberCheckboxes(selectedIds = []) {
  if (!els.deptMemberCheckboxes) return;
  const sel = new Set(selectedIds);
  const nodes = (state.agents || [])
    .filter((a) => a.is_active)
    .map((a) => {
      const label = document.createElement('label');
      label.className = 'shop-checkbox-label';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = a.id;
      cb.checked = sel.has(a.id);
      const curDept = a.department ? ` (${formatDepartmentLabel(a.department)})` : '';
      label.append(cb, document.createTextNode(`${a.display_name}${curDept}`));
      return label;
    });
  els.deptMemberCheckboxes.replaceChildren(...nodes);
}

async function loadDepartmentsManagementList() {
  const data = await api('/api/departments');
  state.departments = data.departments || [];
  if (els.agTabDeptsCount) els.agTabDeptsCount.textContent = String(state.departments.length);
  renderDepartmentsList();
}

function renderDepartmentsList() {
  if (!els.departmentsListContainer) return;
  if (state.departments.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '24px';
    empty.style.textAlign = 'center';
    empty.style.color = '#64748b';
    empty.style.fontSize = '13px';
    empty.textContent = 'ยังไม่ได้สร้างฝ่าย/แผนก กดปุ่ม "+ เพิ่มฝ่ายใหม่" ด้านบนเพื่อสร้างและตั้งชื่อฝ่ายได้เลย';
    els.departmentsListContainer.replaceChildren(empty);
    return;
  }

  const permLabelMap = new Map(PERMISSION_DEFS.map((p) => [p.key, p.label]));
  const nodes = state.departments.map((dept) => {
    const row = document.createElement('div');
    row.className = 'qr-manage-item';
    if (dept.color) row.style.borderLeft = `4px solid ${dept.color}`;

    const info = document.createElement('div');
    info.className = 'qr-manage-info';

    const head = document.createElement('div');
    head.className = 'qr-manage-head';
    const badge = document.createElement('span');
    badge.className = 'dept-chip';
    badge.textContent = `🏢 ${dept.name}`;
    if (dept.color) {
      badge.style.background = `color-mix(in srgb, ${dept.color} 14%, #ffffff)`;
      badge.style.color = dept.color;
      badge.style.borderColor = `color-mix(in srgb, ${dept.color} 38%, #ffffff)`;
    }
    const cnt = document.createElement('span');
    cnt.className = 'qr-global-tag';
    cnt.textContent = `${dept.member_count || 0} คน`;
    head.append(badge, cnt);

    const membersLine = document.createElement('div');
    membersLine.className = 'qr-manage-text';
    membersLine.textContent =
      (dept.member_names || []).length > 0
        ? `สมาชิก: ${dept.member_names.join(', ')}`
        : 'ยังไม่มีพนักงานในฝ่ายนี้ (กดแก้ไขเพื่อเลือกพนักงานเข้าฝ่าย)';

    info.append(head, membersLine);

    const actions = document.createElement('div');
    actions.className = 'qr-manage-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary compact';
    editBtn.textContent = '✏️ แก้ไข / สมาชิก';
    editBtn.addEventListener('click', () => openDepartmentEditor(dept));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger compact';
    delBtn.textContent = 'ลบ';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`ลบฝ่าย "${dept.name}" ใช่หรือไม่? (พนักงานไม่ถูกลบ แค่ปลดออกจากฝ่ายนี้)`)) return;
      try {
        await api(`/api/departments/${dept.id}`, { method: 'DELETE' });
        await Promise.all([loadDepartmentsManagementList(), loadAgentsManagementList()]);
        showToast(`ลบฝ่าย "${dept.name}" เรียบร้อยแล้ว`);
      } catch (err) {
        showToast(`ลบไม่สำเร็จ: ${err.message}`);
      }
    });

    actions.append(editBtn, delBtn);
    row.append(info, actions);
    return row;
  });

  els.departmentsListContainer.replaceChildren(...nodes);
}

function formatBirthdayInfo(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) {
    age -= 1;
  }
  let nextBday = new Date(now.getFullYear(), m - 1, d);
  if (nextBday < today) {
    nextBday = new Date(now.getFullYear() + 1, m - 1, d);
  }
  const daysUntil = Math.round((nextBday - today) / 86_400_000);
  const label = `${d} ${thaiMonths[m - 1] || mStr} ${y}${age >= 0 && age < 130 ? ` (${age} ปี)` : ''}`;
  return { label, isToday: daysUntil === 0, daysUntil };
}

function getClientAgentRank(u) {
  if (!u) return 0;
  if (u.is_super_admin || u.role === 'super_admin') return 4;
  if (u.role === 'owner') return 3;
  if (u.role === 'admin' || u.role === 'supervisor' || u.permissions?.can_manage_agents) return 2;
  return 1;
}

async function loadAgentsManagementList() {
  const data = await api('/api/agents');
  state.agents = data.agents || [];
  if (Array.isArray(data.workspaceChannels)) {
    state.workspaceChannels = data.workspaceChannels;
  }
  if (Array.isArray(data.onlineAgentIds)) {
    state.onlineAgentIds = new Set(data.onlineAgentIds);
  }
  renderAgents();
  renderAgentsManagementList();
}

function renderAgentsManagementList() {
  const allAgents = state.agents || [];
  const onlineSet = state.onlineAgentIds instanceof Set ? state.onlineAgentIds : new Set();
  if (state.currentUser?.id) onlineSet.add(state.currentUser.id);
  const totalOnlineCount = allAgents.filter((a) => onlineSet.has(a.id)).length;

  if (els.agentsQuotaPill && state.workspace) {
    els.agentsQuotaPill.textContent = `🟢 ออนไลน์ ${totalOnlineCount} · ${state.agents.length} / ${state.workspace.max_agents} คน`;
  }

  const chMap = new Map(getAssignableWorkspaceChannels().map((c) => [c.id, c]));
  const deptColorMap = new Map(
    (state.departments || []).map((d) => [String(d.name || '').trim().toLowerCase(), d.color || '#7c3aed'])
  );

  // Build ordered team/department buckets: All Area (top) -> workspace departments -> Unassigned (end)
  const ALL_AREA_KEY = '__all_area__';
  const UNASSIGNED_KEY = '__unassigned__';
  const ONLINE_FILTER_KEY = '__online__';
  const groupOrder = [];
  const groupMeta = new Map();

  for (const d of (state.departments || [])) {
    const clean = String(d.name || '').trim();
    if (!clean || isAllAreaDept(clean)) continue;
    const key = clean.toLowerCase();
    if (!groupMeta.has(key)) {
      groupOrder.push(key);
      groupMeta.set(key, { key, label: clean, deptValue: clean, color: d.color || '#7c3aed', total: 0 });
    }
  }
  let allAreaCount = 0;
  for (const ag of allAgents) {
    const clean = String(ag.department || '').trim();
    if (isAllAreaDept(clean)) {
      allAreaCount += 1;
      if (!groupMeta.has(ALL_AREA_KEY)) {
        groupOrder.push(ALL_AREA_KEY);
        groupMeta.set(ALL_AREA_KEY, {
          key: ALL_AREA_KEY,
          label: '🌐 All Area (เรียกใช้ได้ทุกทีม)',
          deptValue: ALL_AREA_DEPT,
          color: '#4f46e5',
          total: 0,
        });
      }
      groupMeta.get(ALL_AREA_KEY).total += 1;
      continue;
    }
    const key = clean ? clean.toLowerCase() : UNASSIGNED_KEY;
    if (!groupMeta.has(key)) {
      groupOrder.push(key);
      groupMeta.set(key, {
        key,
        label: clean || 'ยังไม่ระบุทีม / ฝ่าย',
        deptValue: clean,
        color: clean ? (ag.department_color || deptColorMap.get(key) || '#7c3aed') : '#94a3b8',
        total: 0,
      });
    }
    groupMeta.get(key).total += 1;
  }

  // Order: All Area first -> Specific Teams -> Unassigned last
  const sortedGroupKeys = [];
  if (groupMeta.has(ALL_AREA_KEY)) sortedGroupKeys.push(ALL_AREA_KEY);
  for (const k of groupOrder) {
    if (k !== ALL_AREA_KEY && k !== UNASSIGNED_KEY) sortedGroupKeys.push(k);
  }
  if (groupMeta.has(UNASSIGNED_KEY)) sortedGroupKeys.push(UNASSIGNED_KEY);

  // Reset team filter if active team no longer exists
  if (
    state.agTeamFilter !== 'all' &&
    state.agTeamFilter !== ONLINE_FILTER_KEY &&
    !groupMeta.has(state.agTeamFilter)
  ) {
    state.agTeamFilter = 'all';
  }

  // Render Team + Online Filter Pills
  if (els.agTeamFilterPills) {
    const pills = [];
    const allPill = document.createElement('button');
    allPill.type = 'button';
    allPill.className = `ch-filter-pill${state.agTeamFilter === 'all' ? ' active' : ''}`;
    allPill.textContent = `ทั้งหมด (${allAgents.length})`;
    allPill.addEventListener('click', () => {
      state.agTeamFilter = 'all';
      renderAgentsManagementList();
    });
    pills.push(allPill);

    const onlinePill = document.createElement('button');
    onlinePill.type = 'button';
    onlinePill.className = `ch-filter-pill${state.agTeamFilter === ONLINE_FILTER_KEY ? ' active' : ''}`;
    onlinePill.textContent = `🟢 ออนไลน์ (${totalOnlineCount})`;
    onlinePill.addEventListener('click', () => {
      state.agTeamFilter = ONLINE_FILTER_KEY;
      renderAgentsManagementList();
    });
    pills.push(onlinePill);

    for (const key of sortedGroupKeys) {
      const gm = groupMeta.get(key);
      if (!gm || gm.total === 0) continue;
      const p = document.createElement('button');
      p.type = 'button';
      p.className = `ch-filter-pill${state.agTeamFilter === key ? ' active' : ''}`;
      p.textContent = `${key === ALL_AREA_KEY ? '🌐 All Area' : gm.label} (${gm.total})`;
      if (key === ALL_AREA_KEY) {
        p.title = 'กลุ่ม All Area แยกอิสระ สามารถเรียกใช้และมอบหมายงาน/ร้านค้าได้ทุกทีม';
      }
      p.addEventListener('click', () => {
        state.agTeamFilter = key;
        renderAgentsManagementList();
      });
      pills.push(p);
    }
    els.agTeamFilterPills.replaceChildren(...pills);
  }

  // Filter agents by selected team / online status & search text
  const q = (state.agSearch || '').trim().toLowerCase();

  const filtered = allAgents.filter((ag) => {
    const cleanDept = String(ag.department || '').trim();
    const isAllArea = isAllAreaDept(cleanDept);
    const key = isAllArea ? ALL_AREA_KEY : (cleanDept ? cleanDept.toLowerCase() : UNASSIGNED_KEY);
    if (state.agTeamFilter === ONLINE_FILTER_KEY) {
      if (!onlineSet.has(ag.id)) return false;
    } else if (state.agTeamFilter !== 'all' && key !== state.agTeamFilter) {
      return false;
    }
    if (q) {
      const deptSearch = isAllArea ? 'all area ทุกทีม' : cleanDept;
      const onlineSearch = onlineSet.has(ag.id) ? 'online ออนไลน์' : 'offline ออฟไลน์';
      const hay = `${ag.display_name} ${ag.email} ${ag.role_name || ag.role} ${deptSearch} ${onlineSearch} ${ag.full_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ch-table-card';
    const inner = document.createElement('div');
    inner.className = 'ch-empty-state';
    inner.textContent = allAgents.length === 0
      ? 'ยังไม่มีบัญชีทีมงานในองค์กรนี้'
      : state.agTeamFilter === ONLINE_FILTER_KEY
        ? 'ยังไม่มีสมาชิกที่ออนไลน์อยู่ตอนนี้'
        : 'ไม่พบรายชื่อที่ตรงกับทีมหรือคำค้นหา';
    empty.appendChild(inner);
    els.agentsListContainer.replaceChildren(empty);
    return;
  }

  // Group filtered members strictly into their own team buckets (All Area stays in its own clean card)
  const grouped = new Map();
  for (const ag of filtered) {
    const cleanDept = String(ag.department || '').trim();
    const isAllArea = isAllAreaDept(cleanDept);
    const key = isAllArea
      ? ALL_AREA_KEY
      : cleanDept
        ? cleanDept.toLowerCase()
        : UNASSIGNED_KEY;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(ag);
  }

  const actorRank = getClientAgentRank(state.currentUser);
  const sectionNodes = [];

  for (const key of sortedGroupKeys) {
    const members = grouped.get(key);
    if (!members || members.length === 0) continue;
    const gm = groupMeta.get(key);

    members.sort((a, b) => {
      const onlineDiff = (onlineSet.has(b.id) ? 1 : 0) - (onlineSet.has(a.id) ? 1 : 0);
      if (onlineDiff !== 0) return onlineDiff;
      const rankDiff = getClientAgentRank(b) - getClientAgentRank(a);
      if (rankDiff !== 0) return rankDiff;
      return String(a.display_name || '').localeCompare(String(b.display_name || ''), 'th');
    });

    const groupOnlineCount = members.filter((m) => onlineSet.has(m.id)).length;

    const card = document.createElement('section');
    const isCollapsed = state.collapsedAgentTeams?.has(key) && state.agTeamFilter === 'all' && !q;
    card.className = `ag-team-group${isCollapsed ? ' collapsed' : ''}`;

    const header = document.createElement('div');
    header.className = 'ag-team-header';

    const hLeft = document.createElement('div');
    hLeft.className = 'ag-team-header-left';
    const dot = document.createElement('span');
    dot.className = 'ag-team-dot';
    dot.style.background = gm.color;
    const title = document.createElement('span');
    title.className = 'ag-team-title';
    title.textContent = gm.label;
    const countPill = document.createElement('span');
    countPill.className = 'ag-team-count';
    countPill.textContent = `${members.length} คน`;
    hLeft.append(dot, title, countPill);
    if (groupOnlineCount > 0) {
      const onPill = document.createElement('span');
      onPill.className = 'ag-team-online-count';
      onPill.textContent = `● ออนไลน์ ${groupOnlineCount}`;
      hLeft.append(onPill);
    }

    const hRight = document.createElement('div');
    hRight.className = 'ag-team-header-right';
    if (gm.deptValue && hasUserPerm(state.currentUser, 'can_manage_agents')) {
      const quickAddBtn = document.createElement('button');
      quickAddBtn.type = 'button';
      quickAddBtn.className = 'ag-team-add-btn';
      quickAddBtn.textContent = key === ALL_AREA_KEY ? '+ เพิ่ม All Area' : '+ เพิ่มเข้าทีมนี้';
      quickAddBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openAgentEditor(null, gm.deptValue);
      });
      hRight.append(quickAddBtn);
    }

    const ns = 'http://www.w3.org/2000/svg';
    const chev = document.createElementNS(ns, 'svg');
    chev.setAttribute('class', 'ag-team-chevron');
    chev.setAttribute('width', '15');
    chev.setAttribute('height', '15');
    chev.setAttribute('viewBox', '0 0 16 16');
    chev.setAttribute('fill', 'none');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M4 6L8 10L12 6');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.7');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    chev.appendChild(path);
    hRight.append(chev);

    header.append(hLeft, hRight);
    header.addEventListener('click', () => {
      const willCollapse = !card.classList.contains('collapsed');
      card.classList.toggle('collapsed', willCollapse);
      if (willCollapse) state.collapsedAgentTeams.add(key);
      else state.collapsedAgentTeams.delete(key);
    });

    const body = document.createElement('div');
    body.className = 'ag-team-body';

    for (const ag of members) {
      const row = document.createElement('div');
      row.className = `ag-member-row${ag.is_active ? '' : ' is-suspended'}`;

      const left = document.createElement('div');
      left.className = 'ag-member-left';

      const isOnline = onlineSet.has(ag.id);
      const avWrap = document.createElement('div');
      avWrap.className = 'ag-avatar-wrap';
      const av = document.createElement('div');
      av.className = 'user-mini-avatar';
      av.style.background = ag.avatar_color || '#2563eb';
      av.textContent = (ag.display_name || '?').slice(0, 2);
      const dotStatus = document.createElement('span');
      dotStatus.className = `ag-online-dot${isOnline ? ' online' : ''}`;
      dotStatus.title = isOnline ? 'กำลังออนไลน์อยู่ตอนนี้' : 'ออฟไลน์';
      avWrap.append(av, dotStatus);

      const info = document.createElement('div');
      info.className = 'ag-member-info';

      const head = document.createElement('div');
      head.className = 'ag-member-head';

      const nameEl = document.createElement('span');
      nameEl.className = 'ag-member-name';
      nameEl.textContent = ag.display_name;

      const roleTag = document.createElement('span');
      roleTag.className = 'dept-chip';
      const rankNum = getClientAgentRank(ag);
      const tierPrefix = rankNum === 4 ? 'Tier 0 · ' : rankNum === 3 ? 'Tier 1 · ' : rankNum === 2 ? 'Tier 2 · ' : 'Tier 3 · ';
      const displayRoleName = ag.is_super_admin ? 'เจ้าของระบบ' : (ag.role_name || (ag.role === 'agent' ? 'แอดมิน' : ag.role));
      roleTag.textContent = `${tierPrefix}${displayRoleName}`;
      if (ag.role_color) {
        roleTag.style.background = `color-mix(in srgb, ${ag.role_color} 13%, #ffffff)`;
        roleTag.style.color = ag.role_color;
        roleTag.style.borderColor = `color-mix(in srgb, ${ag.role_color} 35%, #ffffff)`;
      }

      head.append(nameEl, roleTag);

      if (isOnline) {
        const onlineBadge = document.createElement('span');
        onlineBadge.className = 'ag-online-pill';
        onlineBadge.textContent = '● ออนไลน์';
        head.append(onlineBadge);
      }

      if (isAllAreaDept(ag.department)) {
        const areaTag = document.createElement('span');
        areaTag.className = 'ag-all-area-pill';
        areaTag.textContent = '🌐 All Area';
        areaTag.title = 'สามารถอยู่และดูงานได้ทุกทีม';
        head.append(areaTag);
      }

      if (!ag.is_active) {
        const suspTag = document.createElement('span');
        suspTag.className = 'vch-status claimed';
        suspTag.textContent = 'ระงับแล้ว';
        head.append(suspTag);
      }
      if (ag.totp_enabled) {
        const totpTag = document.createElement('span');
        totpTag.className = 'totp-status-pill on';
        totpTag.textContent = '🛡 2FA';
        head.append(totpTag);
      }

      if (!ag.is_super_admin) {
        const ownOverrides = ag.custom_permissions && typeof ag.custom_permissions === 'object' ? ag.custom_permissions : {};
        const roleObj = (state.roles || []).find((r) => r.id === ag.role_id) || null;
        for (const def of ROLE_PERMISSION_DEFS) {
          if (def.key === 'can_see_all_channels') continue;
          if (typeof ownOverrides[def.key] !== 'boolean') continue;
          const roleDefVal = getEffectiveRolePerm(roleObj, def.key);
          if (ownOverrides[def.key] === roleDefVal) continue;
          const p = document.createElement('span');
          if (ownOverrides[def.key] === true) {
            p.className = `ag-soidao-grant-pill${def.key === 'can_soidao_void' ? ' void' : ''}`;
            p.textContent = `+ ${def.shortLabel}`;
            p.title = `ได้รับสิทธิ์พิเศษรายบุคคล: ${def.label}`;
          } else {
            p.className = 'ag-soidao-revoke-pill';
            p.textContent = `🚫 ปิด ${def.shortLabel}`;
            p.title = `ถูกปิดสิทธิ์เฉพาะบุคคล: ${def.label}`;
          }
          head.append(p);
        }
      }

      const meta = document.createElement('div');
      meta.className = 'ag-member-meta';
      const shopScopeText = hasUserPerm(ag, 'can_see_all_channels')
        ? 'เห็นทุกร้าน'
        : (ag.channel_ids || []).length === 0
          ? 'ยังไม่กำหนดร้าน'
          : `${(ag.channel_ids || []).length} ร้าน`;
      const loginText = ag.last_login_at ? ` · ล่าสุด ${formatTime(ag.last_login_at)}` : '';
      const metaText = document.createElement('span');
      metaText.textContent = `${ag.email} · ${shopScopeText}${loginText}`;
      meta.append(metaText);

      if (!hasUserPerm(ag, 'can_see_all_channels') && (ag.channel_ids || []).length > 0) {
        for (const cid of ag.channel_ids) {
          const ch = chMap.get(cid);
          if (!ch) continue;
          const p = document.createElement('span');
          p.className = `channel-pill ${ch.platform}`;
          p.textContent = `${ch.platform === 'line' ? 'LINE' : 'FB'} ${ch.shop_code}`;
          meta.append(p);
        }
      }

      info.append(head, meta);

      // Personal info (Full Name & Birth Date) strictly visible to Tier 0 Super Admin only
      if (state.currentUser?.is_super_admin && (ag.full_name || ag.birth_date)) {
        const privLine = document.createElement('div');
        privLine.className = 'agent-private-line';
        if (ag.full_name) {
          const fnSpan = document.createElement('span');
          fnSpan.textContent = `👤 ${ag.full_name}`;
          privLine.append(fnSpan);
        }
        if (ag.birth_date) {
          const bInfo = formatBirthdayInfo(ag.birth_date);
          if (bInfo) {
            const dobSpan = document.createElement('span');
            dobSpan.textContent = `🎂 ${bInfo.label}`;
            privLine.append(dobSpan);
            if (bInfo.isToday) {
              const pill = document.createElement('span');
              pill.className = 'bday-pill today';
              pill.textContent = '🎉 วันเกิดวันนี้! Happy Birthday';
              privLine.append(pill);
            } else if (bInfo.daysUntil > 0 && bInfo.daysUntil <= 7) {
              const pill = document.createElement('span');
              pill.className = 'bday-pill';
              pill.textContent = `🎂 อีก ${bInfo.daysUntil} วันถึงวันเกิด`;
              privLine.append(pill);
            }
          }
        }
        info.append(privLine);
      }

      left.append(avWrap, info);

      const actions = document.createElement('div');
      actions.className = 'ag-member-actions';

      const targetRank = getClientAgentRank(ag);
      const isProtectedHigher =
        (Boolean(ag.is_super_admin) && !state.currentUser?.is_super_admin)
        || targetRank > actorRank;

      if (isProtectedHigher) {
        const lockBadge = document.createElement('span');
        lockBadge.className = 'perm-pill';
        lockBadge.textContent = ag.is_super_admin
          ? '🔒 Tier 0 เจ้าของระบบ'
          : '🔒 บัญชีระดับสูงกว่า';
        lockBadge.title = 'บัญชีที่มีระดับสิทธิ์สูงกว่าไม่สามารถถูกแก้ไข เตะออก หรือระงับได้';
        actions.append(lockBadge);
      } else {
        const canFullManage = hasUserPerm(state.currentUser, 'can_manage_agents');

        // Tier 0-2 quick shop assignment button ("วันนี้ใครทำร้านไหน")
        if (!ag.is_super_admin && (actorRank >= 2 || canFullManage)) {
          const shopsBtn = document.createElement('button');
          shopsBtn.type = 'button';
          shopsBtn.className = 'ch-ghost-btn shops';
          shopsBtn.textContent = '🏪 เลือกร้าน';
          shopsBtn.title = 'กำหนดร้านค้าที่รับผิดชอบวันนี้ (มีผลทันที)';
          shopsBtn.addEventListener('click', () => openAssignShopsModal(ag));
          actions.append(shopsBtn);
        }

        if (canFullManage) {
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'ch-ghost-btn edit';
          editBtn.textContent = 'แก้ไข';
          editBtn.addEventListener('click', () => openAgentEditor(ag));
          actions.append(editBtn);

          const currentDept = String(ag.department || '').trim();
          if (currentDept) {
            const deptLabel = formatDepartmentLabel(currentDept);
            const leaveTeamBtn = document.createElement('button');
            leaveTeamBtn.type = 'button';
            leaveTeamBtn.className = 'ch-ghost-btn';
            leaveTeamBtn.textContent = 'ออกจากทีม';
            leaveTeamBtn.title = `นำ "${ag.display_name}" ออกจาก ${deptLabel} (บัญชีไม่ถูกลบ)`;
            leaveTeamBtn.addEventListener('click', async () => {
              if (!window.confirm(`นำ "${ag.display_name}" ออกจากทีม "${deptLabel}" ใช่หรือไม่?\n\n(บัญชีจะย้ายไปอยู่หมวด "ยังไม่ระบุทีม / ฝ่าย" ไม่ถูกลบออกจากระบบ)`)) return;
              try {
                await api(`/api/agents/${ag.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ department: '' }),
                });
                if (state.currentUser && ag.id === state.currentUser.id) {
                  state.currentUser.department = '';
                  renderCurrentUserCard();
                }
                await loadAgentsManagementList();
                showToast(`นำ ${ag.display_name} ออกจากทีม ${deptLabel} เรียบร้อยแล้ว`);
              } catch (err) {
                showToast(`นำออกจากทีมไม่สำเร็จ: ${err.message}`);
              }
            });
            actions.append(leaveTeamBtn);
          }

          if (ag.totp_enabled && ag.id !== state.currentUser?.id) {
            const reset2faBtn = document.createElement('button');
            reset2faBtn.type = 'button';
            reset2faBtn.className = 'ch-ghost-btn';
            reset2faBtn.textContent = 'ปลด 2FA';
            reset2faBtn.title = 'รีเซ็ต 2FA กรณีแอดมินทำมือถือหาย';
            reset2faBtn.addEventListener('click', async () => {
              if (!window.confirm(`ยืนยันปลดล็อก 2FA ให้ ${ag.display_name} ใช่หรือไม่?`)) return;
              try {
                await api(`/api/agents/${ag.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ resetTotp: true }),
                });
                await loadAgentsManagementList();
                showToast(`ปลดล็อก 2FA ให้ ${ag.display_name} เรียบร้อยแล้ว`);
              } catch (err) {
                showToast(`ปลดล็อก 2FA ไม่สำเร็จ: ${err.message}`);
              }
            });
            actions.append(reset2faBtn);
          }

          if (ag.id !== state.currentUser?.id) {
            const kickBtn = document.createElement('button');
            kickBtn.type = 'button';
            kickBtn.className = 'ch-ghost-btn';
            kickBtn.textContent = '🚪 เตะออก';
            kickBtn.title = 'บังคับออกจากระบบทุกเครื่องทันที';
            kickBtn.addEventListener('click', async () => {
              if (!window.confirm(`บังคับออกจากระบบบัญชี "${ag.display_name}" ทุกเครื่องทันทีใช่หรือไม่?`)) return;
              try {
                await api(`/api/agents/${ag.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ forceLogout: true }),
                });
                showToast(`บังคับออกจากระบบบัญชี ${ag.display_name} เรียบร้อยแล้ว`);
              } catch (err) {
                showToast(`ทำรายการไม่สำเร็จ: ${err.message}`);
              }
            });
            actions.append(kickBtn);

            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.className = ag.is_active ? 'ch-ghost-btn danger' : 'ch-ghost-btn copied';
            toggleBtn.style.padding = '6px 9px';
            toggleBtn.textContent = ag.is_active ? 'ระงับ' : 'เปิดใช้';
            toggleBtn.addEventListener('click', async () => {
              try {
                await api(`/api/agents/${ag.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ isActive: !ag.is_active }),
                });
                await loadAgentsManagementList();
                showToast(ag.is_active ? `ระงับบัญชี ${ag.display_name} แล้ว` : `เปิดใช้งาน ${ag.display_name} แล้ว`);
              } catch (err) {
                showToast(err.message);
              }
            });
            actions.append(toggleBtn);

            if (!ag.is_super_admin) {
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'ch-ghost-btn danger';
              delBtn.textContent = '🗑 ลบ';
              delBtn.title = 'ลบบัญชีที่ไม่ได้ใช้ออกจากระบบถาวร (ประวัติแชทเดิมยังอยู่ครบ)';
              delBtn.addEventListener('click', async () => {
                const ok = window.confirm(
                  `ลบบัญชี "${ag.display_name}" (${ag.email}) ออกจากระบบถาวรใช่หรือไม่?\n\n• ประวัติแชทและข้อความที่เคยตอบจะยังอยู่ครบ\n• คืนโควตาจำนวนพนักงานทันที`
                );
                if (!ok) return;
                try {
                  await api(`/api/agents/${ag.id}`, { method: 'DELETE' });
                  await loadAgentsManagementList();
                  showToast(`ลบบัญชี ${ag.display_name} ออกจากระบบเรียบร้อยแล้ว`);
                } catch (err) {
                  showToast(`ลบบัญชีไม่สำเร็จ: ${err.message}`);
                }
              });
              actions.append(delBtn);
            }
          }
        }
      }

      row.append(left, actions);
      body.append(row);
    }

    card.append(header, body);
    sectionNodes.push(card);
  }

  els.agentsListContainer.replaceChildren(...sectionNodes);
}

// -----------------------------------------------------------------------------
// 8. Manage Channels & Copy Full Webhook URL (Supervisor / Admin)
// -----------------------------------------------------------------------------
function getFullWebhookUrl(webhookPath) {
  const base = state.publicBaseUrl || window.location.origin;
  return `${base.replace(/\/+$/, '')}${webhookPath}`;
}

const SHOP_THEME_PRESETS = [
  { hex: '#06c755', name: 'เขียว LINE' },
  { hex: '#8b5cf6', name: 'ม่วง' },
  { hex: '#2563eb', name: 'น้ำเงิน' },
  { hex: '#f97316', name: 'ส้ม' },
  { hex: '#ec4899', name: 'ชมพู' },
  { hex: '#ef4444', name: 'แดง' },
  { hex: '#14b8a6', name: 'เขียวมิ้นท์' },
  { hex: '#d97706', name: 'เหลืองอำพัน' },
  { hex: '#334155', name: 'กรมท่า' },
];

function getCustomShopColorsStorageKey() {
  return `dmcare_custom_shop_colors_${state.currentUser?.id || 'default'}`;
}

function loadUserCustomShopColors() {
  try {
    const raw = localStorage.getItem(getCustomShopColorsStorageKey());
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveUserCustomShopColor(channelId, hexOrNull) {
  const map = loadUserCustomShopColors();
  const clean = /^#[0-9a-fA-F]{6}$/.test(String(hexOrNull || ''))
    ? String(hexOrNull).toLowerCase()
    : null;
  if (clean) map[channelId] = clean;
  else delete map[channelId];
  state.customShopColors = map;
  try {
    localStorage.setItem(getCustomShopColorsStorageKey(), JSON.stringify(map));
  } catch {
    // ignore quota error
  }
  renderChannels();
  renderConversations();
  if (state.activeConversation) {
    renderActiveChat(state.activeConversation);
  }
}

function getChannelThemeColor(channelId, fallbackColor = null) {
  if (channelId) {
    const customMap = state.customShopColors || loadUserCustomShopColors();
    if (customMap && customMap[channelId]) return customMap[channelId];
  }
  if (fallbackColor) return fallbackColor;
  const ch = state.channels.find((c) => c.id === channelId);
  return ch?.theme_color || null;
}

let activeShopColorPopoverEl = null;
let activeShopColorPopoverChannelId = null;

function closeSidebarShopColorPopover() {
  if (activeShopColorPopoverEl) {
    activeShopColorPopoverEl.classList.add('hidden');
  }
  activeShopColorPopoverChannelId = null;
}

function ensureSidebarShopColorPopover() {
  if (activeShopColorPopoverEl) return activeShopColorPopoverEl;
  const pop = document.createElement('div');
  pop.id = 'sidebarShopColorPopover';
  pop.className = 'shop-color-popover hidden';
  pop.addEventListener('click', (e) => e.stopPropagation());
  document.body.appendChild(pop);
  document.addEventListener('click', () => closeSidebarShopColorPopover());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSidebarShopColorPopover();
  });
  activeShopColorPopoverEl = pop;
  return pop;
}

function openSidebarShopColorPopover(ch, anchorEl) {
  if (!ch || !anchorEl) return;
  if (activeShopColorPopoverChannelId === ch.id && activeShopColorPopoverEl && !activeShopColorPopoverEl.classList.contains('hidden')) {
    closeSidebarShopColorPopover();
    return;
  }
  const pop = ensureSidebarShopColorPopover();
  activeShopColorPopoverChannelId = ch.id;

  const customMap = state.customShopColors || loadUserCustomShopColors();
  const hasPersonal = Boolean(customMap[ch.id]);
  const current = getChannelThemeColor(ch.id, ch.theme_color) || '';

  const head = document.createElement('div');
  head.className = 'shop-color-pop-head';
  const titleWrap = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'shop-color-pop-title';
  title.textContent = `🎨 สีร้าน: ${ch.shop_code} · ${ch.name.replace(/^ร้าน |^เพจ /, '')}`;
  const sub = document.createElement('div');
  sub.className = 'shop-color-pop-sub';
  sub.textContent = hasPersonal
    ? 'กำลังใช้สีที่คุณปรับเอง (ไม่กระทบหน้าจอคนอื่น)'
    : 'เลือกสีที่ชอบได้อิสระ (ปรับเฉพาะหน้าจอของคุณ)';
  titleWrap.append(title, sub);

  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'icon-btn';
  closeX.style.cssText = 'width:24px;height:24px;font-size:16px;';
  closeX.textContent = '×';
  closeX.addEventListener('click', () => closeSidebarShopColorPopover());
  head.append(titleWrap, closeX);

  const swatches = document.createElement('div');
  swatches.className = 'shop-color-pop-swatches';

  const footer = document.createElement('div');
  footer.className = 'shop-color-pop-footer';

  const customWrap = document.createElement('label');
  customWrap.className = 'shop-color-custom-wrap';
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = 'shop-color-custom-input';
  colorInput.value = /^#[0-9a-fA-F]{6}$/.test(current) ? current : '#8b5cf6';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = `shop-color-reset-btn${!hasPersonal ? ' active' : ''}`;
  resetBtn.textContent = 'คืนค่าเดิม';
  resetBtn.title = 'กลับไปใช้สีเริ่มต้นขององค์กร';

  for (const preset of SHOP_THEME_PRESETS) {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = `shop-color-swatch${current.toLowerCase() === preset.hex ? ' active' : ''}`;
    sw.style.background = preset.hex;
    sw.title = `${preset.name} (${preset.hex})`;
    sw.addEventListener('click', () => {
      saveUserCustomShopColor(ch.id, preset.hex);
      colorInput.value = preset.hex;
      swatches.querySelectorAll('.shop-color-swatch').forEach((el) => el.classList.remove('active'));
      sw.classList.add('active');
      resetBtn.classList.remove('active');
      sub.textContent = 'กำลังใช้สีที่คุณปรับเอง (ไม่กระทบหน้าจอคนอื่น)';
      showToast(`🎨 เปลี่ยนสีร้าน ${ch.shop_code} เป็นสี${preset.name}แล้ว (เฉพาะหน้าจอของคุณ)`);
    });
    swatches.appendChild(sw);
  }

  colorInput.addEventListener('input', () => {
    saveUserCustomShopColor(ch.id, colorInput.value);
    swatches.querySelectorAll('.shop-color-swatch').forEach((el) => el.classList.remove('active'));
    resetBtn.classList.remove('active');
    sub.textContent = 'กำลังใช้สีที่คุณปรับเอง (ไม่กระทบหน้าจอคนอื่น)';
  });
  customWrap.append(colorInput, document.createTextNode('กำหนดสีเอง'));

  resetBtn.addEventListener('click', () => {
    saveUserCustomShopColor(ch.id, null);
    showToast(`คืนค่าสีเริ่มต้นของร้าน ${ch.shop_code} แล้ว`);
    closeSidebarShopColorPopover();
  });

  footer.append(customWrap, resetBtn);

  // Optional: Managers with can_manage_channels can also push their chosen color as the org-wide default
  if (hasUserPerm(state.currentUser, 'can_manage_channels')) {
    const orgBtn = document.createElement('button');
    orgBtn.type = 'button';
    orgBtn.className = 'shop-color-pop-org-btn';
    orgBtn.textContent = '🌐 ใช้สีนี้เป็นสีเริ่มต้นของทุกคนในองค์กร';
    orgBtn.addEventListener('click', async () => {
      const chosen = getChannelThemeColor(ch.id, ch.theme_color) || colorInput.value;
      try {
        await api(`/api/channels/${ch.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ themeColor: chosen }),
        });
        ch.theme_color = chosen;
        saveUserCustomShopColor(ch.id, null);
        showToast(`🌐 ตั้งสีเริ่มต้นของร้าน ${ch.shop_code} สำหรับทั้งองค์กรเรียบร้อยแล้ว`);
        closeSidebarShopColorPopover();
      } catch (err) {
        showToast(`บันทึกสีองค์กรไม่สำเร็จ: ${err.message}`);
      }
    });
    footer.append(orgBtn);
  }

  pop.replaceChildren(head, swatches, footer);
  pop.classList.remove('hidden');

  // Position cleanly beside the clicked sidebar item within viewport bounds
  const rect = anchorEl.getBoundingClientRect();
  const popWidth = 260;
  const popHeight = pop.offsetHeight || 220;
  let left = Math.min(window.innerWidth - popWidth - 12, rect.right + 14);
  if (left < 12) left = 12;
  let top = rect.top - 12;
  if (top + popHeight > window.innerHeight - 12) {
    top = Math.max(12, window.innerHeight - popHeight - 12);
  }
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

function applyShopPillTheme(pillEl, color) {
  if (color) {
    pillEl.style.background = `color-mix(in srgb, ${color} 15%, #ffffff)`;
    pillEl.style.color = color;
    pillEl.style.border = `1px solid color-mix(in srgb, ${color} 35%, #ffffff)`;
  } else {
    pillEl.style.background = '';
    pillEl.style.color = '';
    pillEl.style.border = '';
  }
}

function renderShopColorPicker(containerEl, hiddenInputEl, initialColor = '') {
  if (!containerEl || !hiddenInputEl) return;
  const current = /^#[0-9a-fA-F]{6}$/.test(String(initialColor || ''))
    ? String(initialColor).toLowerCase()
    : '';
  hiddenInputEl.value = current;

  const nodes = [];
  for (const preset of SHOP_THEME_PRESETS) {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = `shop-color-swatch${current === preset.hex ? ' active' : ''}`;
    sw.style.background = preset.hex;
    sw.title = `${preset.name} (${preset.hex})`;
    sw.setAttribute('aria-label', preset.name);
    sw.addEventListener('click', () => renderShopColorPicker(containerEl, hiddenInputEl, preset.hex));
    nodes.push(sw);
  }

  const customWrap = document.createElement('label');
  customWrap.className = 'shop-color-custom-wrap';
  customWrap.title = 'เลือกสีเองตามใจชอบ';
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = 'shop-color-custom-input';
  colorInput.value = current || '#8b5cf6';
  colorInput.addEventListener('input', () => {
    hiddenInputEl.value = colorInput.value.toLowerCase();
    containerEl.querySelectorAll('.shop-color-swatch, .shop-color-reset-btn').forEach((el) => el.classList.remove('active'));
  });
  customWrap.append(colorInput, document.createTextNode('กำหนดเอง'));
  nodes.push(customWrap);

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = `shop-color-reset-btn${!current ? ' active' : ''}`;
  resetBtn.textContent = 'ค่าเริ่มต้น';
  resetBtn.addEventListener('click', () => renderShopColorPicker(containerEl, hiddenInputEl, ''));
  nodes.push(resetBtn);

  containerEl.replaceChildren(...nodes);
}

function openChannelEditor(ch) {
  state.editingChannelId = ch.id;
  els.editChannelHeading.textContent = `แก้ไขตั้งค่า: [${ch.platform.toUpperCase()} ${ch.shop_code}] ${ch.name}`;
  els.editChName.value = ch.name;
  els.editChExternalId.value = ch.external_channel_id;
  els.editChAccessToken.value = '';
  els.editChSecret.value = '';
  els.editChSecretWrap.classList.toggle('hidden', ch.platform !== 'line');
  renderShopColorPicker(els.editChColorPalette, els.editChThemeColor, ch.theme_color || '');
  els.editChannelForm.classList.remove('hidden');
  els.editChannelForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function createChannelPlatformSvg(platform) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  const path = document.createElementNS(ns, 'path');
  if (platform === 'line') {
    path.setAttribute('d', 'M12 3C6.48 3 2 6.58 2 11c0 2.55 1.49 4.83 3.84 6.31-.15.56-.96 3.16-.99 3.35 0 0-.02.17.09.24.11.06.24.01.24.01.32-.04 3.7-2.42 4.28-2.83.82.12 1.67.18 2.54.18 5.52 0 10-3.58 10-8s-4.48-7.26-10-7.26z');
  } else {
    path.setAttribute('d', 'M12 2C6.48 2 2 6.14 2 11.26c0 2.91 1.45 5.51 3.72 7.21V22l3.4-1.87c.91.25 1.87.39 2.88.39 5.52 0 10-4.14 10-9.26S17.52 2 12 2zm1.07 12.46l-2.55-2.72-4.97 2.72 5.47-5.81 2.61 2.72 4.91-2.72-5.47 5.81z');
  }
  svg.appendChild(path);
  return svg;
}

function createGhostIconSvg(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (type === 'copy') {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', '9'); r.setAttribute('y', '9'); r.setAttribute('width', '13'); r.setAttribute('height', '13'); r.setAttribute('rx', '2');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1');
    svg.append(r, p);
  } else if (type === 'edit') {
    const p1 = document.createElementNS(ns, 'path');
    p1.setAttribute('d', 'M12 20h9');
    const p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', 'M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z');
    svg.append(p1, p2);
  } else if (type === 'trash') {
    const p1 = document.createElementNS(ns, 'path');
    p1.setAttribute('d', 'M3 6h18');
    const p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6');
    const p3 = document.createElementNS(ns, 'path');
    p3.setAttribute('d', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2');
    svg.append(p1, p2, p3);
  }
  return svg;
}

function renderManageChannelsList() {
  const isSuper = Boolean(state.currentUser?.is_super_admin);
  if (els.liveEnvBanner) {
    if (isSuper) {
      const envBadge = state.isProduction ? 'PRODUCTION' : 'DEV';
      const dbLabel = state.dbEngine === 'postgres' ? 'PostgreSQL' : 'SQLite';
      const storageLabel = state.storageProvider === 'cloudflare-r2' ? 'R2' : 'Local';
      const modeLabel = state.liveDeliveryEnabled ? 'Live Delivery' : 'Mock Delivery';
      els.liveEnvBanner.textContent = `${envBadge} · ${dbLabel} · ${storageLabel} · ${modeLabel}${state.publicBaseUrl ? ` · ${state.publicBaseUrl}` : ''}`;
      els.liveEnvBanner.classList.remove('hidden');
    } else {
      els.liveEnvBanner.classList.add('hidden');
    }
  }
  if (els.channelsQuotaPill && state.workspace) {
    els.channelsQuotaPill.textContent = `${state.channels.length} / ${state.workspace.max_channels} ร้าน`;
  }

  const platformFilter = state.manageChFilterPlatform || 'all';
  const q = (state.manageChSearch || '').trim().toLowerCase();
  const filtered = state.channels.filter((ch) => {
    if (platformFilter !== 'all' && ch.platform !== platformFilter) return false;
    if (q) {
      const hay = `${ch.name} ${ch.shop_code} ${ch.external_channel_id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ch-empty-state';
    empty.textContent = state.channels.length === 0
      ? 'ยังไม่มีร้านค้าในองค์กรนี้ กดปุ่ม "+ เพิ่มร้านค้า" มุมขวาบนเพื่อเชื่อมต่อ LINE OA หรือ Facebook Page'
      : 'ไม่พบร้านค้าที่ตรงกับตัวกรองหรือคำค้นหา';
    els.manageChannelsList.replaceChildren(empty);
    return;
  }

  const nodes = filtered.map((ch) => {
    const row = document.createElement('div');
    row.className = `ch-row${ch.is_active ? '' : ' is-paused'}`;

    // Left: Identity (Color Avatar + Name + Code Chip + Clean Metadata)
    const identity = document.createElement('div');
    identity.className = 'ch-identity';

    const avatar = document.createElement('div');
    avatar.className = 'ch-avatar';
    const defaultBg = ch.platform === 'line' ? '#06c755' : '#1877f2';
    avatar.style.background = ch.theme_color || defaultBg;
    avatar.title = ch.theme_color ? `สีธีมร้าน: ${ch.theme_color}` : (ch.platform === 'line' ? 'LINE OA' : 'Facebook Page');
    avatar.appendChild(createChannelPlatformSvg(ch.platform));

    const info = document.createElement('div');
    info.className = 'ch-info';

    const titleLine = document.createElement('div');
    titleLine.className = 'ch-title-line';

    const nameEl = document.createElement('span');
    nameEl.className = 'ch-name';
    nameEl.textContent = ch.name;

    const codeChip = document.createElement('span');
    codeChip.className = 'ch-code-chip mono';
    codeChip.textContent = `${ch.platform === 'line' ? 'LINE' : 'FB'} · ${ch.shop_code}`;

    titleLine.append(nameEl, codeChip);

    const metaLine = document.createElement('div');
    metaLine.className = 'ch-meta-line';

    const connStatus = document.createElement('span');
    connStatus.className = `ch-meta-dot${ch.has_real_token ? ' connected' : ''}`;
    connStatus.textContent = ch.has_real_token ? 'เชื่อมต่อ Token จริง' : 'Mock Token';

    const idSpan = document.createElement('span');
    idSpan.className = 'mono';
    idSpan.textContent = `· ID ${ch.external_channel_id}`;

    metaLine.append(connStatus, idSpan);
    info.append(titleLine, metaLine);
    identity.append(avatar, info);

    // Right: Toggle Switch + Clean Ghost Action Buttons
    const controls = document.createElement('div');
    controls.className = 'ch-controls';

    const toggleWrap = document.createElement('label');
    toggleWrap.className = `ch-toggle-wrap${ch.is_active ? ' is-on' : ''}`;
    toggleWrap.title = ch.is_active ? 'เลื่อนปิดเพื่อพักร้านชั่วคราว (ไม่รับข้อความเข้าและไม่ส่งออก)' : 'เลื่อนเปิดเพื่อเริ่มรับ-ส่งแชทร้านนี้';

    const toggleLabel = document.createElement('span');
    toggleLabel.className = 'ch-toggle-label';
    toggleLabel.textContent = ch.is_active ? 'เปิดใช้งาน' : 'พักชั่วคราว';

    const switchEl = document.createElement('span');
    switchEl.className = 'ch-switch';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(ch.is_active);
    checkbox.setAttribute('aria-label', `${ch.is_active ? 'พักร้าน' : 'เปิดใช้งานร้าน'} ${ch.name}`);
    checkbox.addEventListener('change', async () => {
      const targetActive = checkbox.checked;
      checkbox.disabled = true;
      try {
        await api(`/api/channels/${ch.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: targetActive }),
        });
        const refreshed = await api('/api/channels');
        state.channels = refreshed.channels;
        renderChannels();
        renderManageChannelsList();
        showToast(targetActive ? `เปิดใช้งานร้าน ${ch.name} แล้ว` : `พักร้าน ${ch.name} ชั่วคราวแล้ว`);
      } catch (err) {
        checkbox.checked = !targetActive;
        checkbox.disabled = false;
        showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
      }
    });

    const track = document.createElement('span');
    track.className = 'ch-switch-track';
    switchEl.append(checkbox, track);
    toggleWrap.append(toggleLabel, switchEl);

    const actionGroup = document.createElement('div');
    actionGroup.className = 'ch-action-group';

    const fullUrl = getFullWebhookUrl(ch.webhook_url);
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'ch-ghost-btn';
    copyBtn.title = `คัดลอก Webhook URL: ${fullUrl}`;
    const copyText = document.createElement('span');
    copyText.textContent = 'Webhook';
    copyBtn.append(createGhostIconSvg('copy'), copyText);
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(fullUrl);
        copyBtn.classList.add('copied');
        copyText.textContent = 'คัดลอกแล้ว ✓';
        showToast(`คัดลอก Webhook URL แล้ว: ${fullUrl}`);
        setTimeout(() => {
          copyBtn.classList.remove('copied');
          copyText.textContent = 'Webhook';
        }, 1600);
      } catch {
        showToast(fullUrl);
      }
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'ch-ghost-btn edit';
    editBtn.title = 'แก้ไขชื่อ, Token หรือสีธีมของร้านนี้';
    const editText = document.createElement('span');
    editText.textContent = 'แก้ไข / สี';
    editBtn.append(createGhostIconSvg('edit'), editText);
    editBtn.addEventListener('click', () => openChannelEditor(ch));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ch-ghost-btn danger';
    delBtn.title = 'ลบร้านค้านี้ออกจากระบบ';
    delBtn.setAttribute('aria-label', `ลบร้าน ${ch.name}`);
    delBtn.appendChild(createGhostIconSvg('trash'));
    delBtn.addEventListener('click', async () => {
      const convNote = ch.total_conversations > 0
        ? `\n⚠️ ร้านนี้มีประวัติแชททั้งหมด ${ch.total_conversations} ห้องที่จะถูกลบไปด้วย!`
        : '';
      if (!window.confirm(`ยืนยันลบร้าน "${ch.name}" (${ch.platform.toUpperCase()} ${ch.shop_code}) หรือไม่?${convNote}`)) {
        return;
      }
      try {
        await api(`/api/channels/${ch.id}`, { method: 'DELETE' });
        if (state.filter.channelId === ch.id) {
          state.filter.channelId = 'all';
        }
        if (state.activeConversation?.channel_id === ch.id) {
          closeActiveConversation();
        }
        const refreshed = await api('/api/channels');
        state.channels = refreshed.channels;
        renderChannels();
        renderManageChannelsList();
        await loadConversations();
        showToast(`ลบร้าน "${ch.name}" เรียบร้อยแล้ว`);
      } catch (err) {
        showToast(`ลบร้านไม่สำเร็จ: ${err.message}`);
      }
    });

    actionGroup.append(copyBtn, editBtn, delBtn);
    controls.append(toggleWrap, actionGroup);
    row.append(identity, controls);
    return row;
  });

  els.manageChannelsList.replaceChildren(...nodes);
}

// -----------------------------------------------------------------------------
// 9. Workspace Dashboard (Tier 1 & Tier 2) + Super Admin SaaS Console (Tier 1)
// -----------------------------------------------------------------------------
function makeKpiCard(label, value, sub = '', accent = '') {
  const card = document.createElement('div');
  card.className = `dash-kpi-card${accent ? ` accent-${accent}` : ''}`;
  const sp = document.createElement('span');
  sp.textContent = label;
  const st = document.createElement('strong');
  st.textContent = String(value);
  card.append(sp, st);
  if (sub) {
    const sm = document.createElement('small');
    sm.textContent = sub;
    card.append(sm);
  }
  return card;
}

function getBangkokTodayYmd() {
  const bkk = new Date(Date.now() + 7 * 3_600_000);
  return `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, '0')}-${String(bkk.getUTCDate()).padStart(2, '0')}`;
}

function shiftYmd(ymd, deltaDays) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) ? String(ymd) : getBangkokTodayYmd();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function syncDashRangeControlsUI(range) {
  if (els.dashRangeSelect) els.dashRangeSelect.value = range;
  if (els.dashRangePills) {
    els.dashRangePills.querySelectorAll('[data-dash-range]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dashRange === range);
    });
  }
  els.dashSingleDayWrap?.classList.toggle('hidden', range !== 'day');
  els.dashCustomDateWrap?.classList.toggle('hidden', range !== 'custom');
  if (range === 'day' && els.dashSingleDate && !els.dashSingleDate.value) {
    els.dashSingleDate.value = getBangkokTodayYmd();
  }
}

async function loadWorkspaceDashboard(range = els.dashRangeSelect.value || '30d') {
  try {
    syncDashRangeControlsUI(range);
    const slaTargetMin = Number(els.dashSlaSelect?.value || localStorage.getItem('dmcare_sla_target') || 3);
    const params = new URLSearchParams({ range, slaTargetMin: String(slaTargetMin) });
    if (range === 'day') {
      const targetDay = els.dashSingleDate?.value || getBangkokTodayYmd();
      if (els.dashSingleDate) els.dashSingleDate.value = targetDay;
      params.set('startDate', targetDay);
      params.set('endDate', targetDay);
    } else if (range === 'custom') {
      if (els.dashStartDate?.value) params.set('startDate', els.dashStartDate.value);
      if (els.dashEndDate?.value) params.set('endDate', els.dashEndDate.value);
    }
    const data = await api(`/api/dashboard?${params.toString()}`);
    state.lastDashboardData = data;
    if (els.dashStartDate && !els.dashStartDate.value && data.startDate) els.dashStartDate.value = data.startDate;
    if (els.dashEndDate && !els.dashEndDate.value && data.endDate) els.dashEndDate.value = data.endDate;
    renderWorkspaceDashboard(data);
  } catch (err) {
    showToast(`โหลด Dashboard ไม่สำเร็จ: ${err.message}`);
  }
}

function renderDashPeakChart(peakData) {
  if (!els.dashPeakChart) return;
  const hours = peakData?.hours || [];
  const peak = peakData?.peakHour || null;
  if (els.dashPeakSummary) {
    els.dashPeakSummary.textContent = peak
      ? `🔥 พีคสุดช่วง ${peak.rangeLabel} (${peak.inbound.toLocaleString()} ข้อความเข้า) · เวลาไทย UTC+7`
      : 'เวลาไทย UTC+7 · ยังไม่มีข้อมูลข้อความเข้าในช่วงเวลานี้';
  }
  const maxVal = Math.max(1, ...hours.map((h) => h.inbound || 0));
  const cols = hours.map((h) => {
    const col = document.createElement('div');
    col.className = 'dash-bar-col';
    col.title = `${h.rangeLabel}\nลูกค้าเข้า: ${h.inbound} ข้อความ\nแอดมินตอบ: ${h.outbound} ข้อความ`;

    const barsWrap = document.createElement('div');
    barsWrap.className = 'dash-bar-bars';

    const bar = document.createElement('div');
    const isPeak = Boolean(peak && h.hour === peak.hour && h.inbound > 0);
    bar.className = `dash-bar${isPeak ? ' is-peak' : ''}`;
    bar.style.height = h.inbound > 0 ? `${Math.max(8, Math.round((h.inbound / maxVal) * 100))}%` : '3px';
    barsWrap.append(bar);

    const lbl = document.createElement('span');
    lbl.className = 'dash-bar-lbl mono';
    lbl.textContent = h.hour % 3 === 0 || h.hour === 23 ? String(h.hour).padStart(2, '0') : '';

    col.append(barsWrap, lbl);
    return col;
  });
  els.dashPeakChart.replaceChildren(...cols);
}

let dashTrendTooltipEl = null;

function ensureDashTrendTooltip() {
  if (dashTrendTooltipEl) return dashTrendTooltipEl;
  const el = document.createElement('div');
  el.className = 'dash-trend-tooltip hidden';
  document.body.appendChild(el);
  dashTrendTooltipEl = el;
  return el;
}

function hideDashTrendTooltip() {
  dashTrendTooltipEl?.classList.add('hidden');
}

function showDashTrendTooltip(d, clientX, clientY) {
  const tt = ensureDashTrendTooltip();
  const replyRatio = d.inbound > 0 ? Math.round((d.outbound / d.inbound) * 100) : 0;
  const title = document.createElement('div');
  title.className = 'dash-trend-tt-title';
  title.textContent = `📅 ${d.label} (${d.date})`;

  const makeRow = (lbl, val, color) => {
    const r = document.createElement('div');
    r.className = 'dash-trend-tt-row';
    const l = document.createElement('span');
    l.textContent = lbl;
    const v = document.createElement('strong');
    v.style.color = color || '#fff';
    v.textContent = val;
    r.append(l, v);
    return r;
  };

  const hint = document.createElement('div');
  hint.className = 'dash-trend-tt-hint';
  hint.textContent = '💡 คลิกแท่งเพื่อเจาะดูข้อมูลเฉพาะวันนี้';

  tt.replaceChildren(
    title,
    makeRow('🔵 ข้อความลูกค้าเข้า', `${(d.inbound || 0).toLocaleString()}`, '#93c5fd'),
    makeRow('🟢 แอดมินตอบกลับ', `${(d.outbound || 0).toLocaleString()}${d.inbound > 0 ? ` (${replyRatio}%)` : ''}`, '#6ee7b7'),
    makeRow('➕ แอดใหม่ (LINE)', `+${(d.follows || 0).toLocaleString()}`, '#5eead4'),
    makeRow('🔓 ปลดบล็อก', `+${(d.unblocks || 0).toLocaleString()}`, '#cbd5e1'),
    makeRow('🔴 บล็อก', `-${(d.blocks || 0).toLocaleString()}`, '#fca5a5'),
    hint
  );
  tt.classList.remove('hidden');

  const w = tt.offsetWidth || 200;
  const h = tt.offsetHeight || 150;
  let left = clientX + 14;
  if (left + w > window.innerWidth - 10) left = Math.max(10, clientX - w - 14);
  let top = clientY - h - 10;
  if (top < 10) top = Math.min(window.innerHeight - h - 10, clientY + 14);
  tt.style.left = `${left}px`;
  tt.style.top = `${top}px`;
}

function formatCompactAxisNum(n) {
  const num = Number(n || 0);
  if (num >= 1000) {
    const k = num / 1000;
    return `${k >= 10 ? Math.round(k) : Number(k.toFixed(1))}k`;
  }
  return String(Math.round(num));
}

function renderDashTrendChart(trends = []) {
  if (!els.dashTrendChart) return;
  hideDashTrendTooltip();
  const mode = state.dashTrendMode || 'messages';

  if (els.dashTrendModeTabs) {
    els.dashTrendModeTabs.querySelectorAll('[data-trend-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.trendMode === mode);
    });
  }

  if (els.dashTrendLegend) {
    const legendItems = mode === 'audience'
      ? [
          { cls: 'follow', text: 'แอดใหม่ (Follow)' },
          { cls: 'blk', text: 'บล็อก (Unfollow)' },
        ]
      : [
          { cls: 'in', text: 'ลูกค้าเข้า' },
          { cls: 'out', text: 'แอดมินตอบ' },
          { cls: 'blk', text: 'ป้ายแดง = ยอดบล็อกวันนั้น' },
        ];
    els.dashTrendLegend.replaceChildren(
      ...legendItems.map((it) => {
        const sp = document.createElement('span');
        const dot = document.createElement('i');
        dot.className = `lg-dot ${it.cls}`;
        sp.append(dot, it.text);
        return sp;
      })
    );
  }

  if (!trends.length) {
    if (els.dashTrendSummary) els.dashTrendSummary.textContent = 'ยังไม่มีข้อมูลในช่วงเวลานี้';
    els.dashTrendChart.textContent = 'ยังไม่มีข้อมูลแนวโน้มรายวัน';
    return;
  }

  // Single-day view (Today / Yesterday / Single Day): show clean horizontal breakdown card instead of 1 skinny bar
  if (trends.length === 1) {
    const d = trends[0];
    if (els.dashTrendSummary) {
      els.dashTrendSummary.textContent = `สรุปข้อมูลประจำวัน ${d.label} (${d.date}) · แยกสัดส่วนชัดเจน`;
    }
    const card = document.createElement('div');
    card.className = 'dash-single-day-card';
    const items = mode === 'audience'
      ? [
          { lbl: '➕ แอดใหม่', val: d.follows || 0, bg: 'linear-gradient(90deg,#14b8a6,#0d9488)' },
          { lbl: '🔓 ปลดบล็อก', val: d.unblocks || 0, bg: 'linear-gradient(90deg,#38bdf8,#0284c7)' },
          { lbl: '🔴 บล็อก', val: d.blocks || 0, bg: 'linear-gradient(90deg,#f87171,#dc2626)' },
        ]
      : [
          { lbl: '🔵 ข้อความเข้า', val: d.inbound || 0, bg: 'linear-gradient(90deg,#3b82f6,#2563eb)' },
          { lbl: '🟢 แอดมินตอบ', val: d.outbound || 0, bg: 'linear-gradient(90deg,#34d399,#10b981)' },
          { lbl: '➕ แอดใหม่', val: d.follows || 0, bg: 'linear-gradient(90deg,#14b8a6,#0d9488)' },
          { lbl: '🔴 บล็อก', val: d.blocks || 0, bg: 'linear-gradient(90deg,#f87171,#dc2626)' },
        ];
    const maxItem = Math.max(1, ...items.map((i) => i.val));
    for (const it of items) {
      const row = document.createElement('div');
      row.className = 'dash-sd-row';
      const lbl = document.createElement('span');
      lbl.className = 'dash-sd-lbl';
      lbl.textContent = it.lbl;
      const track = document.createElement('div');
      track.className = 'dash-sd-track';
      const fill = document.createElement('div');
      fill.className = 'dash-sd-fill';
      fill.style.background = it.bg;
      fill.style.width = it.val > 0 ? `${Math.max(4, Math.round((it.val / maxItem) * 100))}%` : '0%';
      track.append(fill);
      const val = document.createElement('span');
      val.className = 'dash-sd-val';
      val.textContent = it.val.toLocaleString();
      row.append(lbl, track, val);
      card.append(row);
    }
    els.dashTrendChart.replaceChildren(card);
    return;
  }

  // Smart Auto-Trim leading all-zero days so active days aren't squished to the right edge
  const firstActiveIdx = trends.findIndex(
    (d) => (d.inbound || 0) > 0 || (d.outbound || 0) > 0 || (d.follows || 0) > 0 || (d.blocks || 0) > 0
  );
  let visible = trends;
  let trimmedCount = 0;
  if (firstActiveIdx > 2 && trends.length > 7) {
    const startIdx = Math.max(0, Math.min(firstActiveIdx - 1, trends.length - 7));
    visible = trends.slice(startIdx);
    trimmedCount = startIdx;
  }

  const metricValues = visible.map((d) =>
    mode === 'audience'
      ? Math.max(d.follows || 0, d.blocks || 0)
      : Math.max(d.inbound || 0, d.outbound || 0)
  );
  const rawMax = Math.max(1, ...metricValues);
  // Round Y-axis ceiling to a clean human-friendly number
  const niceMax = rawMax <= 10
    ? Math.ceil(rawMax / 2) * 2
    : rawMax <= 100
      ? Math.ceil(rawMax / 20) * 20
      : rawMax <= 1000
        ? Math.ceil(rawMax / 100) * 100
        : Math.ceil(rawMax / 500) * 500;

  // Compute clean summary stats
  const activeDays = visible.filter((d) =>
    mode === 'audience' ? (d.follows || 0) + (d.blocks || 0) > 0 : (d.inbound || 0) + (d.outbound || 0) > 0
  );
  if (els.dashTrendSummary) {
    if (mode === 'audience') {
      const totalF = visible.reduce((s, d) => s + (d.follows || 0), 0);
      const totalB = visible.reduce((s, d) => s + (d.blocks || 0), 0);
      els.dashTrendSummary.textContent = `รวมแอดใหม่ +${totalF.toLocaleString()} · บล็อก -${totalB.toLocaleString()}${trimmedCount > 0 ? ` · ซ่อน ${trimmedCount} วันแรกที่ยังไม่มีข้อมูล` : ''} · คลิกแท่งเพื่อเจาะรายวัน`;
    } else {
      let peakDay = visible[0];
      for (const d of visible) {
        if ((d.inbound || 0) > (peakDay.inbound || 0)) peakDay = d;
      }
      const totalIn = visible.reduce((s, d) => s + (d.inbound || 0), 0);
      const avgIn = activeDays.length > 0 ? Math.round(totalIn / activeDays.length) : 0;
      els.dashTrendSummary.textContent = peakDay && peakDay.inbound > 0
        ? `พีคสุด ${peakDay.label} (${peakDay.inbound.toLocaleString()} เข้า) · เฉลี่ย ${avgIn.toLocaleString()}/วัน${trimmedCount > 0 ? ` · แสดงเฉพาะ ${visible.length} วันที่มีข้อมูล` : ''} · คลิกแท่งดูรายวัน`
        : 'ยังไม่มีข้อความเข้าในช่วงเวลานี้';
    }
  }

  const yAxis = document.createElement('div');
  yAxis.className = 'dash-trend-yaxis';
  for (const v of [niceMax, Math.round(niceMax / 2), 0]) {
    const sp = document.createElement('span');
    sp.textContent = formatCompactAxisNum(v);
    yAxis.append(sp);
  }

  const plot = document.createElement('div');
  plot.className = 'dash-trend-plot';

  const showDirectVals = visible.length <= 10;
  const maxLabels = 7;
  const labelStep = visible.length > maxLabels ? Math.ceil(visible.length / maxLabels) : 1;

  for (let idx = 0; idx < visible.length; idx += 1) {
    const d = visible[idx];
    const col = document.createElement('div');
    col.className = 'dash-trend-col';

    const barsWrap = document.createElement('div');
    barsWrap.className = 'dash-trend-bars';

    const pairs = mode === 'audience'
      ? [
          { val: d.follows || 0, cls: 'follow' },
          { val: d.blocks || 0, cls: 'blk' },
        ]
      : [
          { val: d.inbound || 0, cls: 'in' },
          { val: d.outbound || 0, cls: 'out' },
        ];

    for (const p of pairs) {
      const bw = document.createElement('div');
      bw.className = 'dash-trend-bar-wrap';
      if (showDirectVals && p.val > 0) {
        const valEl = document.createElement('span');
        valEl.className = 'dash-trend-val';
        valEl.textContent = formatCompactAxisNum(p.val);
        bw.append(valEl);
      }
      const bar = document.createElement('div');
      bar.className = `dash-trend-bar ${p.cls}`;
      const pct = p.val > 0 ? Math.max(4, Math.min(100, Math.round((p.val / niceMax) * 100))) : 0;
      bar.style.height = p.val > 0 ? `${pct}%` : '2px';
      if (p.val === 0) bar.style.opacity = '0.2';
      bw.append(bar);
      barsWrap.append(bw);
    }

    if (mode === 'messages' && (d.blocks || 0) > 0 && visible.length <= 14) {
      const blkBadge = document.createElement('span');
      blkBadge.className = 'dash-trend-blk-dot';
      blkBadge.textContent = `-${d.blocks}`;
      blkBadge.title = `บล็อก ${d.blocks} คน`;
      col.append(blkBadge);
    }

    const showLbl = idx % labelStep === 0 || (idx === visible.length - 1 && (visible.length - 1) % labelStep >= Math.ceil(labelStep / 2));
    if (showLbl || visible.length <= maxLabels) {
      const xlbl = document.createElement('span');
      xlbl.className = 'dash-trend-xlbl';
      xlbl.textContent = d.label;
      col.append(xlbl);
    }

    col.addEventListener('mouseenter', (e) => showDashTrendTooltip(d, e.clientX, e.clientY));
    col.addEventListener('mousemove', (e) => showDashTrendTooltip(d, e.clientX, e.clientY));
    col.addEventListener('mouseleave', () => hideDashTrendTooltip());
    col.addEventListener('click', () => {
      hideDashTrendTooltip();
      if (els.dashSingleDate) els.dashSingleDate.value = d.date;
      loadWorkspaceDashboard('day');
    });

    col.append(barsWrap);
    plot.append(col);
  }

  els.dashTrendChart.replaceChildren(yAxis, plot);
}

function renderDashAgentsTable(data) {
  const allAgents = data?.agents || [];
  const slaTarget = data?.slaTargetMin || 3;
  const UNASSIGNED = '__unassigned__';

  // Build team filter pills dynamically from dashboard agents
  const teamCounts = new Map();
  for (const ag of allAgents) {
    const clean = String(ag.department || '').trim();
    const key = clean ? clean.toLowerCase() : UNASSIGNED;
    const entry = teamCounts.get(key) || { key, label: formatDepartmentLabel(clean) || 'ยังไม่ระบุทีม', count: 0 };
    entry.count += 1;
    teamCounts.set(key, entry);
  }
  if (!state.dashTeamFilter) state.dashTeamFilter = 'all';
  if (state.dashTeamFilter !== 'all' && !teamCounts.has(state.dashTeamFilter)) {
    state.dashTeamFilter = 'all';
  }

  if (els.dashTeamFilterPills) {
    const pills = [];
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `ch-filter-pill${state.dashTeamFilter === 'all' ? ' active' : ''}`;
    allBtn.textContent = `ทุกทีม (${allAgents.length})`;
    allBtn.addEventListener('click', () => {
      state.dashTeamFilter = 'all';
      renderDashAgentsTable(data);
    });
    pills.push(allBtn);

    for (const entry of teamCounts.values()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ch-filter-pill${state.dashTeamFilter === entry.key ? ' active' : ''}`;
      btn.textContent = `${entry.label} (${entry.count})`;
      btn.addEventListener('click', () => {
        state.dashTeamFilter = entry.key;
        renderDashAgentsTable(data);
      });
      pills.push(btn);
    }
    els.dashTeamFilterPills.replaceChildren(...pills);
  }

  const filtered = allAgents.filter((ag) => {
    if (state.dashTeamFilter === 'all') return true;
    const clean = String(ag.department || '').trim();
    if (isAllAreaDept(clean) && state.dashTeamFilter !== UNASSIGNED) return true;
    const key = clean ? clean.toLowerCase() : UNASSIGNED;
    return key === state.dashTeamFilter;
  });

  if (filtered.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.style.textAlign = 'center';
    td.style.color = '#64748b';
    td.textContent = 'ยังไม่มีรายชื่อแอดมินในทีมนี้';
    tr.append(td);
    els.dashAgentsBody.replaceChildren(tr);
    return;
  }

  const medals = ['🥇', '🥈', '🥉'];
  els.dashAgentsBody.replaceChildren(
    ...filtered.map((ag, idx) => {
      const tr = document.createElement('tr');

      // Col 1: Rank & KPI Grade
      const tdRank = document.createElement('td');
      const hasWork = (ag.messages_sent || 0) > 0 || (ag.tasks_completed || 0) > 0;
      const rankPrefix = hasWork && idx < 3 ? `${medals[idx]} ` : `#${idx + 1} `;
      const grade = ag.kpi_grade || { code: 'inactive', label: 'ยังไม่มีข้อมูล' };
      const gradePill = document.createElement('span');
      gradePill.className = `kpi-grade-pill ${grade.code}`;
      gradePill.textContent = `${rankPrefix}${grade.label}`;
      tdRank.append(gradePill);

      // Col 2: Name · Team · Real Role
      const tdName = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = ag.display_name;
      const subLine = document.createElement('div');
      subLine.style.fontSize = '11px';
      subLine.style.color = '#64748b';
      const roleTxt = ag.role_name || (ag.role === 'agent' ? 'แอดมิน' : ag.role);
      subLine.textContent = ag.department ? `${formatDepartmentLabel(ag.department)} · ${roleTxt}` : roleTxt;
      tdName.append(strong, subLine);

      // Col 3: Unique Chats Handled
      const tdChats = document.createElement('td');
      tdChats.style.fontWeight = '700';
      tdChats.textContent = `${(ag.unique_chats ?? 0).toLocaleString()} แชท`;

      // Col 4: Reply Turns / Outbound Messages
      const tdReplies = document.createElement('td');
      tdReplies.textContent = `${(ag.reply_turns ?? 0).toLocaleString()} รอบ · ${(ag.messages_sent ?? 0).toLocaleString()} ข้อความ`;

      // Col 5: Avg Response Time
      const tdAvg = document.createElement('td');
      tdAvg.textContent = ag.avg_response_minutes != null ? `${ag.avg_response_minutes} นาที` : '-';

      // Col 6: % On-Time SLA (Missed Count)
      const tdSla = document.createElement('td');
      if (ag.sla_rate_pct != null) {
        const wrap = document.createElement('span');
        wrap.className = 'kpi-sla-cell';
        const pctEl = document.createElement('strong');
        pctEl.style.color = ag.sla_rate_pct >= 90 ? '#059669' : ag.sla_rate_pct >= 75 ? '#d97706' : '#dc2626';
        pctEl.textContent = `${ag.sla_rate_pct}%`;
        wrap.append(pctEl);
        if ((ag.sla_breached || 0) > 0) {
          const miss = document.createElement('span');
          miss.className = 'kpi-sla-miss';
          miss.title = `ตอบช้าเกินเป้า ${slaTarget} นาที จำนวน ${ag.sla_breached} ครั้ง`;
          miss.textContent = `(ช้า ${ag.sla_breached})`;
          wrap.append(miss);
        }
        tdSla.append(wrap);
      } else {
        tdSla.textContent = '-';
        tdSla.style.color = '#94a3b8';
      }

      // Col 7: To-Do Tasks Completed
      const tdTasks = document.createElement('td');
      tdTasks.textContent = `${(ag.tasks_completed ?? 0).toLocaleString()} งาน`;

      // Col 8: Last Login
      const tdLogin = document.createElement('td');
      tdLogin.textContent = ag.last_login_at ? formatTime(ag.last_login_at) : '-';
      tdLogin.style.color = '#64748b';

      tr.append(tdRank, tdName, tdChats, tdReplies, tdAvg, tdSla, tdTasks, tdLogin);
      return tr;
    })
  );
}

function exportDashboardKpiCsv() {
  const data = state.lastDashboardData;
  if (!data) {
    showToast('ยังไม่มีข้อมูล Dashboard สำหรับส่งออก');
    return;
  }
  const slaTarget = data.slaTargetMin || 3;
  const rows = [
    ['อันดับ', 'ชื่อแอดมิน', 'อีเมล', 'ทีม/ฝ่าย', 'Role', 'เกรด KPI', 'ลูกค้าที่ดูแล (แชท)', 'รอบตอบ', 'ข้อความที่ส่ง', 'เวลาตอบเฉลี่ย (นาที)', `% ตอบทันเป้า (≤${slaTarget} นาที)`, 'ตอบช้าเกินเป้า (ครั้ง)', 'งาน To-Do เสร็จ', 'เข้าระบบล่าสุด'],
  ];
  const filtered = (data.agents || []).filter((ag) => {
    if (!state.dashTeamFilter || state.dashTeamFilter === 'all') return true;
    const clean = String(ag.department || '').trim();
    const key = clean ? clean.toLowerCase() : '__unassigned__';
    return key === state.dashTeamFilter;
  });
  filtered.forEach((ag, idx) => {
    rows.push([
      idx + 1,
      ag.display_name || '',
      ag.email || '',
      formatDepartmentLabel(ag.department) || 'ยังไม่ระบุทีม',
      ag.role_name || ag.role || '',
      ag.kpi_grade?.label || '-',
      ag.unique_chats ?? 0,
      ag.reply_turns ?? 0,
      ag.messages_sent ?? 0,
      ag.avg_response_minutes ?? '-',
      ag.sla_rate_pct != null ? `${ag.sla_rate_pct}%` : '-',
      ag.sla_breached ?? 0,
      ag.tasks_completed ?? 0,
      ag.last_login_at || '-',
    ]);
  });
  const csv = '\uFEFF' + rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dmcare-kpi-${data.startDate || 'report'}_to_${data.endDate || 'now'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('ดาวน์โหลดไฟล์ KPI CSV เรียบร้อยแล้ว');
}

function renderWorkspaceDashboard(data) {
  const ws = data.workspace || state.workspace || {};
  const s = data.summary || {};
  const v = data.vouchers || {};
  const slaTarget = data.slaTargetMin || 3;

  els.dashHeading.textContent = `📊 Dashboard — ${ws.name || 'DmCare'}`;
  const aiTag = ws.ai_enabled ? 'AI Pro: เปิดใช้งาน' : 'AI Pro: ปิด';
  const dateRangeTxt = data.startDate && data.endDate ? ` · ช่วง ${data.startDate} ถึง ${data.endDate}` : '';
  els.dashSubheading.textContent = `แพ็กเกจ ${(ws.plan_code || 'starter').toUpperCase()} · ร้านค้า ${ws.channels_used ?? 0}/${ws.max_channels ?? 0} · แอดมิน ${ws.agents_used ?? 0}/${ws.max_agents ?? 0} · ${aiTag}${dateRangeTxt}`;

  const avgSla = s.avgResponseMinutes != null ? `${s.avgResponseMinutes} นาที` : 'ยังไม่มีข้อมูล';
  const slaSub = s.slaRatePct != null
    ? `ทันเป้า ≤${slaTarget}น.: ${s.slaRatePct}% (ช้า ${s.slaBreachedReplies ?? 0})`
    : `คำนวณจาก ${s.measuredReplies ?? 0} รอบตอบ`;
  const blockSub = `แอดใหม่ +${s.followsCount ?? 0} · ปลดบล็อก +${s.unblocksCount ?? 0} · อัตราบล็อก ${s.blockRatePct ?? 0}%`;

  els.dashKpiGrid.replaceChildren(
    makeKpiCard('ข้อความลูกค้าเข้า', (s.inboundMessages ?? 0).toLocaleString(), `LINE ${s.lineInbound ?? 0} · FB ${s.fbInbound ?? 0}`, 'blue'),
    makeKpiCard('รอตอบ / ต้องดำเนินการ', `${s.unreplied ?? 0} / ${s.pending ?? 0}`, `แชททั้งหมด ${s.all ?? 0} ห้อง`, 'amber'),
    makeKpiCard(`เวลาตอบเฉลี่ย (เป้า ≤${slaTarget}น.)`, avgSla, slaSub, 'purple'),
    makeKpiCard('ลูกค้าบล็อก (LINE)', (s.blocksCount ?? 0).toLocaleString(), blockSub, 'red'),
    makeKpiCard('แอดมินตอบออก', (s.outboundMessages ?? 0).toLocaleString(), `วัดรอบตอบได้ ${s.measuredReplies ?? 0} รอบ`, 'green')
  );

  // Render Peak Hours (00:00–23:59) & Daily Trend Charts
  renderDashPeakChart(data.peakHours);
  renderDashTrendChart(data.dailyTrends);

  // Channels + Follow/Block Stats + LINE Reply API 25,000 Quota Bars
  const chList = data.channels || [];
  if (chList.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.style.textAlign = 'center';
    td.style.color = '#64748b';
    td.textContent = 'ยังไม่มีร้านค้าในองค์กรนี้';
    tr.append(td);
    els.dashChannelsBody.replaceChildren(tr);
  } else {
    els.dashChannelsBody.replaceChildren(
      ...chList.map((ch) => {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = `channel-pill ${ch.platform}`;
        pill.textContent = `${ch.platform === 'line' ? 'LINE' : 'FB'} ${ch.shop_code}`;
        tdName.append(pill, ` ${ch.name}`);

        const tdOpen = document.createElement('td');
        tdOpen.textContent = `${ch.open_conversations} (ยังไม่อ่าน ${ch.unread_count})`;

        const tdIn = document.createElement('td');
        tdIn.textContent = String(ch.inbound_count);

        const tdOut = document.createElement('td');
        tdOut.textContent = String(ch.outbound_count);

        const tdBlock = document.createElement('td');
        const bWrap = document.createElement('span');
        bWrap.className = 'block-stat-pill';
        const addSpan = document.createElement('span');
        addSpan.className = 'add-num';
        addSpan.textContent = `+${ch.follows_count ?? 0}`;
        addSpan.title = `แอดใหม่ ${ch.follows_count ?? 0} · ปลดบล็อก ${ch.unblocks_count ?? 0}`;
        const slash = document.createElement('span');
        slash.style.color = '#94a3b8';
        slash.textContent = '/';
        const blkSpan = document.createElement('span');
        blkSpan.className = 'blk-num';
        blkSpan.textContent = `-${ch.blocks_count ?? 0}`;
        const pctSpan = document.createElement('span');
        pctSpan.style.color = '#64748b';
        pctSpan.style.fontSize = '11px';
        pctSpan.textContent = `(${ch.block_rate_pct ?? 0}%)`;
        bWrap.append(addSpan, slash, blkSpan, pctSpan);
        tdBlock.append(bWrap);

        const tdQuota = document.createElement('td');
        if (ch.platform === 'line') {
          const pct = Math.min(100, Math.round((ch.line_reply_month / (ch.line_reply_quota || 25000)) * 100));
          const wrap = document.createElement('div');
          wrap.className = 'quota-bar-wrap';
          const track = document.createElement('div');
          track.className = 'quota-bar-track';
          const fill = document.createElement('div');
          fill.className = `quota-bar-fill${pct >= 90 ? ' danger' : pct >= 70 ? ' warn' : ''}`;
          fill.style.width = `${pct}%`;
          track.append(fill);
          const lbl = document.createElement('div');
          lbl.className = 'quota-bar-label';
          lbl.textContent = `${ch.line_reply_month.toLocaleString()} / ${(ch.line_reply_quota || 25000).toLocaleString()} (${pct}%)`;
          wrap.append(track, lbl);
          tdQuota.append(wrap);
        } else {
          tdQuota.textContent = 'ไม่จำกัด (FB 24h)';
          tdQuota.style.color = '#64748b';
        }

        const tdPush = document.createElement('td');
        tdPush.textContent = ch.platform === 'line'
          ? `Push ${ch.line_push_month.toLocaleString()}`
          : `FB ส่งออก ${ch.fb_outbound_month.toLocaleString()}`;

        tr.append(tdName, tdOpen, tdIn, tdOut, tdBlock, tdQuota, tdPush);
        return tr;
      })
    );
  }

  // Staff KPI table (with Team Filter Pills & Ranking)
  renderDashAgentsTable(data);

  // Vouchers & Anti-Fraud Summary
  els.dashVoucherStats.replaceChildren(
    (() => {
      const b = document.createElement('div');
      b.className = 'stat-box ok';
      b.innerHTML = `<span>🎁 โค้ดพร้อมแจก / ทั้งหมด</span><strong>${v.availableVouchers ?? 0} / ${v.totalVouchers ?? 0}</strong>`;
      return b;
    })(),
    (() => {
      const b = document.createElement('div');
      b.className = 'stat-box used';
      b.innerHTML = `<span>✅ แจกแล้ว (1/1) · ตรวจผ่าน AI</span><strong>${v.claimedVouchers ?? 0} (ผ่าน ${v.aiPassCount ?? 0})</strong>`;
      return b;
    })(),
    (() => {
      const b = document.createElement('div');
      b.className = 'stat-box';
      b.innerHTML = `<span>🛡 บล็อก Fraud / รูปซ้ำได้</span><strong style="color:#dc2626;">${v.fraudBlockedCount ?? 0} เคส</strong>`;
      return b;
    })()
  );
}

async function loadSaasAdminOverview() {
  try {
    const data = await api('/api/admin/overview');
    state.workspaces = data.workspaces || [];
    renderWorkspaceHeader();
    renderSaasAdminOverview(data);
  } catch (err) {
    showToast(`โหลดแผงควบคุม SaaS ไม่สำเร็จ: ${err.message}`);
  }
}

function showSaasCredentialsBanner({ workspaceName, email, tempPassword, isReset = false }) {
  const loginUrl = state.publicBaseUrl || window.location.origin;
  els.saasCredsTitle.textContent = isReset
    ? `🔑 รีเซ็ตรหัส Owner สำเร็จ (${workspaceName}) — รหัสใช้ครั้งเดียว บังคับเปลี่ยนทันทีตอน Login`
    : `🎉 สร้างองค์กร "${workspaceName}" สำเร็จ — ส่งข้อมูลด้านล่างให้ลูกค้า (บังคับเปลี่ยนรหัสครั้งแรก)`;
  els.saasCredsText.textContent =
    `ลิงก์เข้าสู่ระบบ DmCare: ${loginUrl}\nอีเมล (Owner): ${email}\nรหัสผ่านชั่วคราว (ใช้ครั้งเดียว): ${tempPassword}\n*ระบบจะบังคับให้ตั้งรหัสผ่านส่วนตัวใหม่ทันทีเมื่อเข้าสู่ระบบครั้งแรก`;
  els.saasCredsBanner.classList.remove('hidden');
}

function openWorkspaceEditor(ws) {
  state.editingWorkspaceId = ws.id;
  els.newWorkspaceForm.classList.add('hidden');
  els.editWorkspaceForm.classList.remove('hidden');
  els.editWsHeading.textContent = `⚙ ตั้งค่าองค์กร: ${ws.name}`;
  els.editWsName.value = ws.name;
  if (els.editWsOwnerName) els.editWsOwnerName.value = ws.owner_name && ws.owner_name !== '-' ? ws.owner_name : '';
  if (els.editWsOwnerEmail) els.editWsOwnerEmail.value = ws.owner_email && ws.owner_email !== '-' ? ws.owner_email : '';
  els.editWsPlan.value = ws.plan_code || 'starter';
  els.editWsExpires.value = ws.expires_at ? String(ws.expires_at).slice(0, 10) : '';
  if (els.editWsSessionHours) els.editWsSessionHours.value = String(ws.session_ttl_hours ?? 15);
  els.editWsMaxChannels.value = String(ws.max_channels ?? 5);
  els.editWsMaxAgents.value = String(ws.max_agents ?? 5);
  els.editWsAiEnabled.checked = Boolean(ws.ai_enabled);
  if (els.editWsRequire2fa) els.editWsRequire2fa.checked = ws.require_2fa_onboarding !== false;
  if (els.editWsBundleMode) {
    if (!ws.bundle_enter_enabled) els.editWsBundleMode.value = 'off';
    else if (Number(ws.bundle_delay_sec || 0) >= 10) els.editWsBundleMode.value = 'auto_10';
    else if (Number(ws.bundle_delay_sec || 0) > 0) els.editWsBundleMode.value = 'auto_5';
    else els.editWsBundleMode.value = 'double_enter';
  }
  els.editWsContactNotes.value = ws.contact_notes || '';
  els.editWorkspaceForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderSaasAdminOverview(data) {
  const s = data.summary || {};
  els.saasKpiGrid.replaceChildren(
    makeKpiCard('องค์กรลูกค้า (Active)', `${s.activeWorkspaces ?? 0} / ${s.totalWorkspaces ?? 0}`, `ใกล้หมดอายุ 7 วัน: ${s.expiringSoonWorkspaces ?? 0}`, 'purple'),
    makeKpiCard('ร้านค้าทั้งหมด', s.totalChannels ?? 0, `แอดมินรวม ${s.totalAgents ?? 0} คน`, 'blue'),
    makeKpiCard('ข้อความรวมเดือนนี้', (s.messagesThisMonth ?? 0).toLocaleString(), 'เทียบความจุ Server 500K/เดือน', 'green'),
    makeKpiCard('เรียก Gemini AI เดือนนี้', (s.aiChecksThisMonth ?? 0).toLocaleString(), 'คุมต้นทุน AI API รวม', 'amber')
  );

  const nodes = (data.workspaces || []).map((ws) => {
    const row = document.createElement('div');
    row.className = 'qr-manage-item';

    const info = document.createElement('div');
    info.className = 'qr-manage-info';

    const head = document.createElement('div');
    head.className = 'qr-manage-head';
    const nameEl = document.createElement('strong');
    nameEl.textContent = ws.name;
    const planTag = document.createElement('span');
    planTag.className = `plan-badge ${ws.plan_code || 'starter'}`;
    planTag.textContent = (ws.plan_code || 'starter').toUpperCase();
    const aiTag = document.createElement('span');
    aiTag.className = `vch-status ${ws.ai_enabled ? 'available' : 'claimed'}`;
    aiTag.textContent = ws.ai_enabled ? '🤖 AI Pro: ON' : '🔒 AI: OFF';
    const stTag = document.createElement('span');
    stTag.className = `vch-status ${ws.is_active && !ws.is_expired ? 'available' : 'claimed'}`;
    stTag.textContent = !ws.is_active ? 'ระงับแล้ว' : ws.is_expired ? 'หมดอายุ' : 'ใช้งานปกติ';
    head.append(nameEl, planTag, aiTag);
    if (ws.bundle_enter_enabled) {
      const bTag = document.createElement('span');
      bTag.className = 'vch-status available';
      bTag.textContent = Number(ws.bundle_delay_sec || 0) > 0
        ? `⚡ มัดรวมอัตโนมัติ ${ws.bundle_delay_sec} วิ`
        : '📦 มัดรวม Enter 2 ที';
      head.append(bTag);
    }
    head.append(stTag);

    const sub = document.createElement('div');
    sub.className = 'qr-manage-text';
    const expText = ws.expires_at ? ` · หมดอายุ ${String(ws.expires_at).slice(0, 10)}` : ' · ไม่จำกัดวัน';
    const secText = ` · ⏰ ${ws.session_ttl_hours ?? 15} ชม. · ${ws.require_2fa_onboarding === false ? '2FA อิสระ' : '🛡 บังคับ 2FA'}`;
    sub.textContent = `Owner: ${ws.owner_name} (${ws.owner_email}) · ร้าน ${ws.channel_count}/${ws.max_channels} · แอดมิน ${ws.agent_count}/${ws.max_agents} · ข้อความเดือนนี้ ${ws.messages_this_month.toLocaleString()}${expText}${secText}`;

    info.append(head, sub);

    if (ws.contact_notes) {
      const contactLine = document.createElement('div');
      contactLine.className = 'ws-contact-line';
      contactLine.textContent = `📞 ติดต่อ/บิล: ${ws.contact_notes}`;
      info.append(contactLine);
    }

    const actions = document.createElement('div');
    actions.className = 'ws-actions-wrap';

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'btn btn-dashboard compact';
    switchBtn.textContent = ws.id === state.workspace?.id ? 'กำลังดูอยู่' : '👁 เข้าดู';
    switchBtn.disabled = ws.id === state.workspace?.id;
    switchBtn.addEventListener('click', async () => {
      await switchActiveWorkspace(ws.id);
      closeAllWorkspacePages();
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary compact';
    editBtn.textContent = '⚙ ตั้งค่า / แก้ชื่อ';
    editBtn.addEventListener('click', () => openWorkspaceEditor(ws));

    actions.append(switchBtn, editBtn);

    if (ws.id !== 'ws_default') {
      const renew30Btn = document.createElement('button');
      renew30Btn.type = 'button';
      renew30Btn.className = 'btn btn-voucher compact';
      renew30Btn.textContent = '+30 วัน';
      renew30Btn.title = 'ต่ออายุแพ็กเกจเพิ่ม 30 วัน';
      renew30Btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/workspaces/${ws.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ extendDays: 30 }),
          });
          await loadSaasAdminOverview();
          showToast(`ต่ออายุ "${ws.name}" เพิ่ม 30 วันเรียบร้อย`);
        } catch (err) {
          showToast(err.message);
        }
      });

      const renew365Btn = document.createElement('button');
      renew365Btn.type = 'button';
      renew365Btn.className = 'btn btn-voucher compact';
      renew365Btn.textContent = '+1 ปี';
      renew365Btn.title = 'ต่ออายุแพ็กเกจเพิ่ม 365 วัน';
      renew365Btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/workspaces/${ws.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ extendDays: 365 }),
          });
          await loadSaasAdminOverview();
          showToast(`ต่ออายุ "${ws.name}" เพิ่ม 1 ปีเรียบร้อย`);
        } catch (err) {
          showToast(err.message);
        }
      });

      const resetPwBtn = document.createElement('button');
      resetPwBtn.type = 'button';
      resetPwBtn.className = 'btn btn-secondary compact';
      resetPwBtn.textContent = '🔑 รีเซ็ตรหัส';
      resetPwBtn.title = 'ออกรหัสผ่านชั่วคราวแบบใช้ครั้งเดียวให้ Owner (บังคับเปลี่ยนตอน Login)';
      resetPwBtn.addEventListener('click', async () => {
        if (!window.confirm(`ออกรหัสผ่านชั่วคราวใหม่ให้ Owner (${ws.owner_email}) ของ "${ws.name}" หรือไม่?\nรหัสเดิมจะใช้งานไม่ได้ทันที และระบบจะบังคับให้ลูกค้าตั้งรหัสใหม่เมื่อ Login`)) {
          return;
        }
        try {
          const res = await api(`/api/admin/workspaces/${ws.id}/reset-owner-password`, {
            method: 'POST',
            body: JSON.stringify({}),
          });
          showSaasCredentialsBanner({
            workspaceName: ws.name,
            email: res.ownerEmail,
            tempPassword: res.tempPassword,
            isReset: true,
          });
          showToast(`รีเซ็ตรหัสผ่านของ ${res.ownerEmail} เรียบร้อย`);
        } catch (err) {
          showToast(`รีเซ็ตรหัสไม่สำเร็จ: ${err.message}`);
        }
      });

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = ws.is_active ? 'btn btn-danger compact' : 'btn btn-voucher compact';
      toggleBtn.textContent = ws.is_active ? 'ระงับ' : 'เปิดใช้';
      toggleBtn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/workspaces/${ws.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: !ws.is_active }),
          });
          await loadSaasAdminOverview();
          showToast(ws.is_active ? `ระงับองค์กร "${ws.name}" แล้ว` : `เปิดใช้งานองค์กร "${ws.name}" แล้ว`);
        } catch (err) {
          showToast(err.message);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger compact';
      delBtn.textContent = '🗑 ลบ';
      delBtn.title = 'ลบองค์กรลูกค้านี้ออกจากระบบถาวร (ยืนยัน 2 ชั้น)';
      delBtn.addEventListener('click', async () => {
        const typed = window.prompt(
          `⚠️ คำเตือน: การลบองค์กร "${ws.name}" จะลบร้านค้า (${ws.channel_count}), แอดมิน (${ws.agent_count}), และแชททั้งหมดถาวร!\n\nพิมพ์ชื่อองค์กรให้ตรงเป๊ะเพื่อยืนยัน: ${ws.name}`
        );
        if (typed === null) return;
        if (typed.trim() !== ws.name) {
          showToast('ชื่อองค์กรไม่ตรงกัน ยกเลิกการลบแล้ว');
          return;
        }
        try {
          await api(`/api/admin/workspaces/${ws.id}`, {
            method: 'DELETE',
            body: JSON.stringify({ confirmName: typed.trim() }),
          });
          if (state.workspace?.id === ws.id) {
            await switchActiveWorkspace('ws_default');
          }
          await loadSaasAdminOverview();
          showToast(`ลบองค์กร "${ws.name}" ออกจากระบบเรียบร้อยแล้ว`);
        } catch (err) {
          showToast(`ลบไม่สำเร็จ: ${err.message}`);
        }
      });

      actions.append(renew30Btn, renew365Btn, resetPwBtn, toggleBtn, delBtn);
    }

    row.append(info, actions);
    return row;
  });

  els.saasWorkspacesList.replaceChildren(...nodes);
}

async function switchActiveWorkspace(targetWorkspaceId) {
  try {
    await api('/api/admin/switch-workspace', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: targetWorkspaceId }),
    });
    await startAuthenticatedSession(state.currentUser);
    showToast(`สลับมาที่องค์กร "${state.workspace?.name || targetWorkspaceId}" แล้ว`);
  } catch (err) {
    showToast(`สลับองค์กรไม่สำเร็จ: ${err.message}`);
  }
}

const CRM_TIER_META = {
  vip: { label: '⭐ VIP', cls: 'vip' },
  watchlist: { label: '⚠️ เฝ้าระวัง', cls: 'watchlist' },
  blacklist: { label: '🚫 แบล็กลิสต์', cls: 'blacklist' },
};

function createCrmTierBadge(tier) {
  const meta = CRM_TIER_META[tier];
  if (!meta) return null;
  const span = document.createElement('span');
  span.className = `crm-tier-badge ${meta.cls}`;
  span.textContent = meta.label;
  return span;
}

const AUDIT_CATEGORY_LABELS = {
  chat_crm: 'แชท & CRM',
  channel: 'ร้านค้า',
  team: 'ทีม & สิทธิ์',
  security: 'ความปลอดภัย',
  workspace: 'องค์กร',
  system: 'ระบบ',
};

async function loadCrmDirectory() {
  if (!els.crmDirectoryList) return;
  const params = new URLSearchParams();
  if (state.crmFilterTier && state.crmFilterTier !== 'all') params.set('tier', state.crmFilterTier);
  if (state.crmFilterChannel && state.crmFilterChannel !== 'all') params.set('channelId', state.crmFilterChannel);
  if (state.crmSearch) params.set('q', state.crmSearch);
  try {
    const data = await api(`/api/crm/customers?${params.toString()}`);
    const list = data.customers || [];
    if (els.crmCountPill) els.crmCountPill.textContent = `${list.length} รายการ`;
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ch-empty-state';
      empty.textContent = 'ไม่พบข้อมูลลูกค้าที่ตรงกับเงื่อนไข';
      els.crmDirectoryList.replaceChildren(empty);
      return;
    }

    const nodes = list.map((c) => {
      const row = document.createElement('div');
      row.className = 'ch-row';

      const identity = document.createElement('div');
      identity.className = 'ch-identity';

      const av = document.createElement('div');
      av.className = 'ch-avatar';
      av.style.background = getChannelThemeColor(c.channel_id, c.channel_theme_color) || (c.platform === 'line' ? '#06c755' : '#1877f2');
      av.style.fontWeight = '700';
      av.style.fontSize = '13px';
      av.textContent = (c.customer_name || '?').slice(0, 2);

      const info = document.createElement('div');
      info.className = 'ch-info';

      const titleLine = document.createElement('div');
      titleLine.className = 'ch-title-line';

      const nameEl = document.createElement('span');
      nameEl.className = 'ch-name';
      nameEl.textContent = c.customer_name;

      const shopChip = document.createElement('span');
      shopChip.className = 'ch-code-chip mono';
      shopChip.textContent = `${c.platform === 'line' ? 'LINE' : 'FB'} · ${c.shop_code}`;

      titleLine.append(nameEl, shopChip);
      const tBadge = createCrmTierBadge(c.customer_tier);
      if (tBadge) titleLine.append(tBadge);

      const meta = document.createElement('div');
      meta.className = 'crm-dir-meta';
      const addCopyChip = (icon, value, label) => {
        if (!value) return;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'crm-dir-chip mono';
        chip.textContent = `${icon} ${value}`;
        chip.title = `คลิกคัดลอก${label}`;
        chip.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(value);
            showToast(`คัดลอก${label}แล้ว: ${value}`);
          } catch {
            showToast(value);
          }
        });
        meta.append(chip);
      };
      addCopyChip('👤', c.customer_username, 'ยูสเซอร์');
      addCopyChip('📞', c.customer_phone, 'เบอร์โทร');
      addCopyChip('🏦', c.customer_bank, 'เลขบัญชี');
      if (!c.customer_username && !c.customer_phone && !c.customer_bank) {
        const noCrm = document.createElement('span');
        noCrm.style.color = '#94a3b8';
        noCrm.textContent = c.last_message_preview || 'ยังไม่ได้บันทึกข้อมูล CRM';
        meta.append(noCrm);
      }

      if (c.customer_notes) {
        const noteEl = document.createElement('div');
        noteEl.className = 'ch-meta-line';
        noteEl.textContent = `📝 ${c.customer_notes.slice(0, 110)}`;
        info.append(titleLine, meta, noteEl);
      } else {
        info.append(titleLine, meta);
      }

      identity.append(av, info);

      const controls = document.createElement('div');
      controls.className = 'ch-controls';
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-primary compact';
      openBtn.textContent = '💬 เปิดแชท';
      openBtn.addEventListener('click', async () => {
        closeAllWorkspacePages({ skipSync: true });
        state.filter.platform = 'all';
        state.filter.channelId = 'all';
        state.filter.box = 'all';
        state.filter.q = '';
        if (els.searchInput) els.searchInput.value = '';
        document.querySelectorAll('.tab-btn[data-box]').forEach((b) => {
          b.classList.toggle('active', b.dataset.box === 'all');
        });
        syncTopNavActive();
        renderChannels();
        await loadConversations();
        await selectConversation(c.conversation_id);
      });
      controls.append(openBtn);
      row.append(identity, controls);
      return row;
    });

    els.crmDirectoryList.replaceChildren(...nodes);
  } catch (err) {
    showToast(`โหลดรายชื่อลูกค้าไม่สำเร็จ: ${err.message}`);
  }
}

async function openCrmDirectory() {
  state.crmFilterTier = 'all';
  state.crmFilterChannel = 'all';
  state.crmSearch = '';
  if (els.crmSearchInput) els.crmSearchInput.value = '';
  document.querySelectorAll('#crmTierFilterPills .ch-filter-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.crmTier === 'all');
  });
  if (els.crmChannelFilterSelect) {
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'ทุกร้านค้า';
    els.crmChannelFilterSelect.replaceChildren(
      allOpt,
      ...state.channels.map((ch) => {
        const o = document.createElement('option');
        o.value = ch.id;
        o.textContent = `[${ch.platform === 'line' ? 'LINE' : 'FB'} ${ch.shop_code}] ${ch.name}`;
        return o;
      })
    );
    els.crmChannelFilterSelect.value = 'all';
  }
  openWorkspacePage(els.crmDialog, els.openCrmBtn);
  await loadCrmDirectory();
}

async function loadAuditLogs() {
  if (!els.auditLogList) return;
  const params = new URLSearchParams();
  if (state.auditFilterCat && state.auditFilterCat !== 'all') params.set('category', state.auditFilterCat);
  if (state.auditSearch) params.set('q', state.auditSearch);
  try {
    const data = await api(`/api/audit-logs?${params.toString()}`);
    const logs = data.logs || [];
    if (els.auditLogCountPill) els.auditLogCountPill.textContent = `${logs.length} รายการ`;
    if (logs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ch-empty-state';
      empty.textContent = 'ยังไม่มีประวัติการทำงานในหมวดนี้';
      els.auditLogList.replaceChildren(empty);
      return;
    }

    const nodes = logs.map((log) => {
      const row = document.createElement('div');
      row.className = 'audit-row';

      const main = document.createElement('div');
      main.className = 'audit-main';

      const head = document.createElement('div');
      head.className = 'audit-head';

      const catBadge = document.createElement('span');
      catBadge.className = `audit-cat-badge ${log.category || 'system'}`;
      catBadge.textContent = AUDIT_CATEGORY_LABELS[log.category] || log.category || 'ระบบ';

      const actorEl = document.createElement('strong');
      actorEl.textContent = log.actor_name || 'System';

      head.append(catBadge, actorEl);
      if (log.actor_role) {
        const roleSpan = document.createElement('span');
        roleSpan.style.fontSize = '11.5px';
        roleSpan.style.color = '#64748b';
        roleSpan.textContent = `(${log.actor_role})`;
        head.append(roleSpan);
      }

      const summary = document.createElement('div');
      summary.className = 'audit-summary';
      summary.textContent = log.summary;

      main.append(head, summary);

      const timeEl = document.createElement('div');
      timeEl.className = 'audit-time mono';
      timeEl.textContent = formatTime(log.created_at);

      row.append(main, timeEl);
      return row;
    });

    els.auditLogList.replaceChildren(...nodes);
  } catch (err) {
    showToast(`โหลดประวัติการทำงานไม่สำเร็จ: ${err.message}`);
  }
}

async function openAuditLogViewer() {
  state.auditFilterCat = 'all';
  state.auditSearch = '';
  if (els.auditSearchInput) els.auditSearchInput.value = '';
  document.querySelectorAll('#auditCatFilterPills .ch-filter-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.auditCat === 'all');
  });
  openWorkspacePage(els.auditLogDialog, els.openAuditLogBtn);
  await loadAuditLogs();
}

// -----------------------------------------------------------------------------
// Server Status Monitor & Auto-Pause Webhooks UI
// -----------------------------------------------------------------------------
function formatUptimeShort(sec) {
  const s = Math.max(0, Number(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} วัน ${h} ชม.`;
  if (h > 0) return `${h} ชม. ${m} นาที`;
  return `${m} นาที`;
}

function updateServerStatusNavIndicator(statusData = null) {
  const pill = els.serverStatusNavPill;
  const dot = els.miniServerStatusDot;
  const ws = state.workspace;
  const isPausedAll = statusData
    ? Boolean(statusData.autoPause?.pausedAt || (statusData.channelsSummary?.total > 0 && statusData.channelsSummary?.active === 0))
    : Boolean(ws?.auto_paused_at);
  const isDegraded = statusData
    ? Boolean(!statusData.checks?.db?.ok || !statusData.checks?.lineApi?.ok)
    : false;
  const isBackup = statusData
    ? Boolean(statusData.activeServer?.isBackup)
    : /backup|railway/i.test(state.serverLabel || '');

  let mode = 'ok';
  let text = '● ปกติ';
  if (isPausedAll) {
    mode = 'danger';
    text = '⏸ พักอยู่';
  } else if (isDegraded) {
    mode = 'danger';
    text = '● ขัดข้อง';
  } else if (isBackup) {
    mode = 'warn';
    text = '⚡ สำรอง';
  }

  if (pill) {
    pill.className = `srv-nav-pill ${mode}`;
    pill.textContent = text;
  }
  if (dot) {
    dot.classList.toggle('hidden', mode === 'ok');
    dot.textContent = mode === 'danger' ? '!' : '⚡';
  }
}

function renderServerStatus(data) {
  if (!data) return;
  state.serverStatus = data;
  updateServerStatusNavIndicator(data);

  const srv = data.activeServer || {};
  const checks = data.checks || {};
  const ap = data.autoPause || {};
  const chSum = data.channelsSummary || { total: 0, active: 0, paused: 0 };

  if (els.srvActiveNodePill) {
    els.srvActiveNodePill.textContent = srv.isBackup
      ? `⚡ Active: ${srv.label} (เครื่องสำรอง)`
      : `🟢 Active: ${srv.label} (เครื่องหลัก)`;
    els.srvActiveNodePill.className = `srv-pill ${srv.isBackup ? 'warn' : 'ok'}`;
  }

  const isAllPaused = Boolean(ap.pausedAt || (chSum.total > 0 && chSum.active === 0));
  const isDegraded = !checks.db?.ok || !checks.lineApi?.ok;
  if (els.srvStatusBanner && els.srvBannerTitle && els.srvBannerSub) {
    if (isAllPaused) {
      els.srvStatusBanner.className = 'srv-banner danger';
      els.srvBannerTitle.textContent = '⏸️ Webhook ทุกร้านค้าถูกพักรับแชทอยู่ชั่วคราว';
      const ts = ap.pausedAt ? new Date(ap.pausedAt).toLocaleString('th-TH') : '';
      els.srvBannerSub.textContent = `${ap.pausedReason || 'ถูกสั่งพัก Webhook ทุกร้านค้า'}${ts ? ` · เมื่อ ${ts}` : ''}`;
    } else if (isDegraded) {
      els.srvStatusBanner.className = 'srv-banner danger';
      els.srvBannerTitle.textContent = `🚨 ตรวจพบระบบขัดข้อง (ต่อเนื่องแล้ว ${ap.degradedSeconds || 0} วินาที)`;
      els.srvBannerSub.textContent = ap.enabled
        ? `หากขัดข้องต่อเนื่องครบ ${ap.thresholdMin} นาที ระบบจะสั่งพัก Webhook ทุกร้านค้าให้อัตโนมัติ`
        : 'คำเตือน: ระบบ Auto-Pause ถูกปิดอยู่';
    } else if (srv.isBackup) {
      els.srvStatusBanner.className = 'srv-banner warn';
      els.srvBannerTitle.textContent = `⚡ กำลังทำงานบนเซิร์ฟเวอร์สำรอง (${srv.label})`;
      els.srvBannerSub.textContent = 'Cloudflare Load Balancer สลับทราฟฟิกมาที่เครื่องสำรองอัตโนมัติ แชทยังรับ-ส่งได้ตามปกติ';
    } else {
      els.srvStatusBanner.className = 'srv-banner ok';
      els.srvBannerTitle.textContent = '✅ เซิร์ฟเวอร์และ LINE API ทำงานปกติ 100%';
      els.srvBannerSub.textContent = ap.enabled
        ? `ระบบเฝ้าระวัง Auto-Pause เปิดอยู่ (พัก Webhook อัตโนมัติหากล่มเกิน ${ap.thresholdMin} นาที)`
        : 'ระบบ Auto-Pause ถูกปิดอยู่';
    }
  }

  if (els.srvMetricsGrid) {
    const cards = [
      {
        tone: srv.isBackup ? 'warn' : 'ok',
        label: 'เซิร์ฟเวอร์ที่ทำงานอยู่',
        val: srv.label || 'primary',
        sub: `Uptime ${formatUptimeShort(srv.uptimeSec)} · ออนไลน์ ${srv.onlineAgents || 0} คน`,
      },
      {
        tone: checks.db?.ok ? 'ok' : 'danger',
        label: `ฐานข้อมูล (${String(srv.dbEngine || 'sqlite').toUpperCase()})`,
        val: checks.db?.ok ? '🟢 เชื่อมต่อปกติ' : '🔴 ขัดข้อง',
        sub: checks.db?.ok ? `ความหน่วง ${checks.db.latencyMs ?? 0} ms` : (checks.db?.error || 'DB Error'),
      },
      {
        tone: checks.lineApi?.ok ? 'ok' : 'danger',
        label: 'LINE Messaging API',
        val: checks.lineApi?.ok ? '🟢 ตอบสนองปกติ' : '🔴 ติดต่อไม่ได้',
        sub: checks.lineApi?.ok
          ? `Ping ${checks.lineApi.latencyMs ?? 0} ms${checks.lineApi.cached ? ' (cache)' : ''}`
          : (checks.lineApi?.error || 'LINE API Error'),
      },
      {
        tone: chSum.total > 0 && chSum.active === 0 ? 'danger' : chSum.paused > 0 ? 'warn' : 'ok',
        label: 'สถานะรับ Webhook ร้านค้า',
        val: `${chSum.active} / ${chSum.total} ร้านเปิดรับอยู่`,
        sub: chSum.paused > 0 ? `พักอยู่ ${chSum.paused} ร้าน` : 'เปิดรับแชทครบทุกร้าน',
      },
    ];
    const nodes = cards.map((c) => {
      const el = document.createElement('div');
      el.className = `srv-metric-card ${c.tone}`;
      const lb = document.createElement('div');
      lb.className = 'srv-metric-label';
      lb.textContent = c.label;
      const v = document.createElement('div');
      v.className = 'srv-metric-val';
      v.textContent = c.val;
      const s = document.createElement('div');
      s.className = 'srv-metric-sub';
      s.textContent = c.sub;
      el.append(lb, v, s);
      return el;
    });
    els.srvMetricsGrid.replaceChildren(...nodes);
  }

  if (els.srvAutoPauseEnabled) els.srvAutoPauseEnabled.checked = Boolean(ap.enabled);
  if (els.srvThresholdMinInput) els.srvThresholdMinInput.value = String(ap.thresholdMin || 3);
  if (els.srvOnPrimaryDown) els.srvOnPrimaryDown.checked = Boolean(ap.onPrimaryDown);
  if (els.srvAutoPauseBadge) {
    els.srvAutoPauseBadge.textContent = ap.enabled ? `เปิด (${ap.thresholdMin || 3} นาที)` : 'ปิดอยู่';
    els.srvAutoPauseBadge.className = `srv-pill ${ap.enabled ? 'ok' : 'muted'}`;
  }

  const canControl = Boolean(data.canControl);
  if (els.srvAutoPauseEnabled) els.srvAutoPauseEnabled.disabled = !canControl;
  if (els.srvThresholdMinInput) els.srvThresholdMinInput.disabled = !canControl;
  if (els.srvOnPrimaryDown) els.srvOnPrimaryDown.disabled = !canControl;
  if (els.srvSaveAutoPauseBtn) els.srvSaveAutoPauseBtn.disabled = !canControl;
  if (els.srvPauseAllBtn) els.srvPauseAllBtn.disabled = !canControl || chSum.active === 0;
  if (els.srvResumeAllBtn) {
    const savedLen = Array.isArray(ap.pausedChannelIds) ? ap.pausedChannelIds.length : 0;
    els.srvResumeAllBtn.disabled = !canControl || chSum.paused === 0;
    els.srvResumeAllBtn.textContent = savedLen > 0
      ? `▶️ เปิดรับ Webhook กลับ (${savedLen} ร้านที่พักไว้)`
      : '▶️ เปิดรับ Webhook ทุกร้านค้ากลับ';
  }
  if (els.srvControlHint) {
    els.srvControlHint.textContent = canControl
      ? 'Tier 0–1 (เจ้าขององค์กร) สามารถปรับเงื่อนไขและสั่งพัก/เปิดได้ทันที'
      : 'โหมดดูอย่างเดียว (เฉพาะเจ้าขององค์กร Tier 0–1 ที่ปรับตั้งค่าได้)';
  }
  if (els.srvChannelsStatePill) {
    els.srvChannelsStatePill.textContent = `เปิด ${chSum.active} / พัก ${chSum.paused}`;
    els.srvChannelsStatePill.className = `srv-pill ${chSum.active === 0 && chSum.total > 0 ? 'danger' : chSum.paused > 0 ? 'warn' : 'ok'}`;
  }

  if (els.srvHeartbeatsList) {
    const hbs = Array.isArray(data.heartbeats) ? data.heartbeats : [];
    if (hbs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'srv-muted-hint';
      empty.textContent = 'ยังไม่มีประวัติ Heartbeat (ระบบจะบันทึกอัตโนมัติทุก 30 วินาที)';
      els.srvHeartbeatsList.replaceChildren(empty);
    } else {
      const rows = hbs.map((hb) => {
        const row = document.createElement('div');
        row.className = 'srv-hb-row';
        const left = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = hb.server_label;
        const meta = document.createElement('span');
        meta.className = 'srv-muted-hint';
        meta.style.marginLeft = '6px';
        meta.textContent = hb.ageSec !== null ? `อัปเดตเมื่อ ${hb.ageSec} วิที่แล้ว` : '';
        left.append(strong, meta);
        const badge = document.createElement('span');
        badge.className = `srv-pill ${hb.online ? 'ok' : 'danger'}`;
        badge.textContent = hb.online ? '● ออนไลน์' : '● ขาดการติดต่อ';
        row.append(left, badge);
        return row;
      });
      els.srvHeartbeatsList.replaceChildren(...rows);
    }
  }

  if (els.srvIncidentsList) {
    const incs = Array.isArray(data.recentIncidents) ? data.recentIncidents : [];
    if (incs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'srv-muted-hint';
      empty.textContent = 'ยังไม่มีเหตุการณ์เซิร์ฟเวอร์ล่มหรือการสั่งพัก Webhook ในรอบการทำงานนี้';
      els.srvIncidentsList.replaceChildren(empty);
    } else {
      const rows = incs.map((inc) => {
        const row = document.createElement('div');
        row.className = 'srv-incident-row';
        const icon = inc.type === 'auto_pause' ? '🚨' : inc.type === 'manual_pause' ? '⏸️' : '✅';
        const timeStr = inc.at ? new Date(inc.at).toLocaleString('th-TH') : '';
        row.textContent = `${icon} [${timeStr}] ${inc.reason || inc.type}`;
        return row;
      });
      els.srvIncidentsList.replaceChildren(...rows);
    }
  }

  if (els.srvLastCheckedText) {
    els.srvLastCheckedText.textContent = `เช็คล่าสุด: ${new Date(data.checkedAt || Date.now()).toLocaleTimeString('th-TH')}`;
  }
}

async function loadServerStatus({ nocache = false } = {}) {
  try {
    const data = await api(`/api/server/status${nocache ? '?nocache=1' : ''}`);
    renderServerStatus(data);
  } catch (err) {
    showToast(`โหลดสถานะเซิร์ฟเวอร์ไม่สำเร็จ: ${err.message}`);
  }
}

async function openServerStatusPage() {
  openWorkspacePage(els.serverStatusDialog, els.openServerStatusBtn);
  await loadServerStatus({ nocache: true });
}

function appendHighlightedText(parentEl, rawText, query) {
  const text = String(rawText || '');
  const q = String(query || '').trim();
  if (!q) {
    parentEl.textContent = text;
    return;
  }
  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const frag = document.createDocumentFragment();
  let pos = 0;
  while (pos < text.length) {
    const idx = lowerText.indexOf(lowerQ, pos);
    if (idx === -1) {
      frag.appendChild(document.createTextNode(text.slice(pos)));
      break;
    }
    if (idx > pos) {
      frag.appendChild(document.createTextNode(text.slice(pos, idx)));
    }
    const mark = document.createElement('mark');
    mark.className = 'chat-search-hit';
    mark.textContent = text.slice(idx, idx + q.length);
    frag.appendChild(mark);
    pos = idx + q.length;
  }
  parentEl.replaceChildren(frag);
}

function buildSearchExcerpt(rawText, query, maxLen = 110) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  const q = String(query || '').trim();
  if (!q || text.length <= maxLen) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text.slice(0, maxLen) + '…';
  const half = Math.floor((maxLen - q.length) / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(text.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

function syncSearchScopeBarUI() {
  const hasQ = Boolean((state.filter.q || '').trim());
  els.searchScopeBar?.classList.toggle('hidden', !hasQ);
  const scope = state.filter.searchScope || 'all';
  els.searchScopeBar?.querySelectorAll('[data-search-scope]').forEach((b) => {
    b.classList.toggle('active', b.dataset.searchScope === scope);
  });
}

function renderConversations() {
  if (state.conversations.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '24px';
    empty.style.textAlign = 'center';
    empty.style.color = '#64748b';
    empty.style.fontSize = '13px';
    empty.textContent = 'ไม่พบห้องแชทตามตัวกรองที่เลือก';
    els.conversationList.replaceChildren(empty);
    return;
  }

  const nodes = state.conversations.map((conv, convIdx) => {
    const isUnread = Number(conv.unread_count || 0) > 0;
    const isBulkSelected = state.bulkSelectMode && state.bulkSelectedIds.has(conv.id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = [
      'conv-card',
      conv.id === state.activeConversationId && !state.bulkSelectMode ? 'active' : '',
      isUnread ? `unread ${conv.platform}` : '',
      isBulkSelected ? 'bulk-selected' : '',
    ].filter(Boolean).join(' ');

    const top = document.createElement('div');
    top.className = 'conv-top';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'conv-name-wrap';
    if (state.bulkSelectMode) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'conv-bulk-check';
      cb.checked = isBulkSelected;
      cb.tabIndex = -1;
      cb.setAttribute('aria-label', `เลือกแชท ${conv.customer_name}`);
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      cb.addEventListener('change', () => {
        if (cb.checked) state.bulkSelectedIds.add(conv.id);
        else state.bulkSelectedIds.delete(conv.id);
        state.bulkLastClickedIdx = convIdx;
        updateBulkSelectBarUI();
        renderConversations();
      });
      nameWrap.append(cb);
    }
    if (isUnread) {
      const alertDot = document.createElement('span');
      alertDot.className = `notify-dot ${conv.platform}`;
      alertDot.title = conv.platform === 'line' ? 'ข้อความใหม่จาก LINE' : 'ข้อความใหม่จาก Facebook';
      alertDot.setAttribute('aria-label', alertDot.title);
      nameWrap.append(alertDot);
    }

    const name = document.createElement('span');
    name.className = 'conv-name';
    name.textContent = conv.customer_name;
    nameWrap.append(name);

    const tierBadge = createCrmTierBadge(conv.customer_tier);
    if (tierBadge) nameWrap.append(tierBadge);

    const time = document.createElement('span');
    time.className = 'conv-time';
    time.textContent = formatTime(conv.last_message_at);
    top.append(nameWrap, time);

    const preview = document.createElement('div');
    preview.className = 'conv-preview';
    preview.textContent = conv.last_message_preview || '(ไม่มีข้อความ)';

    const activeSearchQ = (state.filter.q || '').trim();
    let matchBox = null;
    if (activeSearchQ && conv.matched_message) {
      const mm = conv.matched_message;
      matchBox = document.createElement('div');
      matchBox.className = 'conv-match-snippet';

      const mHead = document.createElement('div');
      mHead.className = 'conv-match-head';
      const whoLabel = document.createElement('span');
      whoLabel.textContent = mm.sender_type === 'agent'
        ? `🧑‍💻 ${mm.sender_agent_name || 'แอดมิน'} · ${formatTime(mm.created_at)}`
        : `💬 ลูกค้า · ${formatTime(mm.created_at)}`;
      mHead.append(whoLabel);
      if (Number(conv.matched_message_count || 0) > 1) {
        const cntPill = document.createElement('span');
        cntPill.className = 'conv-match-count';
        cntPill.textContent = `พบ ${conv.matched_message_count} ข้อความ`;
        mHead.append(cntPill);
      }

      const mTxt = document.createElement('div');
      mTxt.className = 'conv-match-text';
      appendHighlightedText(mTxt, buildSearchExcerpt(mm.content_text, activeSearchQ, 120), activeSearchQ);

      matchBox.append(mHead, mTxt);
    }

    const bottom = document.createElement('div');
    bottom.className = 'conv-bottom';

    const leftMeta = document.createElement('div');
    leftMeta.style.display = 'flex';
    leftMeta.style.alignItems = 'center';
    leftMeta.style.gap = '5px';
    leftMeta.style.flexWrap = 'wrap';

    const pill = document.createElement('span');
    pill.className = `channel-pill ${conv.platform}`;
    pill.textContent = `${conv.platform === 'line' ? 'LINE' : 'FB'} ${conv.shop_code}`;
    const cardThemeColor = getChannelThemeColor(conv.channel_id, conv.channel_theme_color);
    if (cardThemeColor) {
      card.classList.add('has-shop-theme');
      card.style.setProperty('--shop-accent', cardThemeColor);
      applyShopPillTheme(pill, cardThemeColor);
    }
    leftMeta.append(pill);

    if (conv.status === 'pending') {
      const pendingChip = document.createElement('span');
      pendingChip.className = 'pending-chip';
      pendingChip.textContent = '🚩 ต้องดำเนินการ';
      leftMeta.append(pendingChip);
    }

    // SLA wait timer on unreplied conversations
    const sla = getSlaInfo(conv);
    if (sla) {
      const slaPill = document.createElement('span');
      slaPill.className = `sla-pill ${sla.level}`;
      slaPill.textContent = sla.label;
      leftMeta.append(slaPill);
    }

    // Live collision viewer / typing pill if another admin is in this chat
    const viewers = getOtherViewers(conv.id);
    if (viewers.length > 0) {
      const typingViewers = viewers.filter((v) => v.isTyping);
      const vp = document.createElement('span');
      if (typingViewers.length > 0) {
        const names = [...new Set(typingViewers.map((v) => v.agentName))];
        vp.className = 'viewer-pill typing';
        vp.textContent =
          names.length > 1
            ? `✍️ ${names[0]} +${names.length - 1} กำลังพิมพ์...`
            : `✍️ ${names[0]} กำลังพิมพ์...`;
      } else {
        const names = [...new Set(viewers.map((v) => v.agentName))];
        vp.className = 'viewer-pill';
        vp.textContent = names.length > 1 ? `👁 ${names[0]} +${names.length - 1}` : `👁 ${names[0]}`;
      }
      leftMeta.append(vp);
    } else if (conv.assigned_agent_name) {
      const agChip = document.createElement('span');
      agChip.className = 'agent-chip';
      agChip.textContent = conv.assigned_agent_name;
      leftMeta.append(agChip);
    }

    bottom.append(leftMeta);

    if (isUnread) {
      const badge = document.createElement('span');
      badge.className = `badge ${conv.platform}`;
      badge.textContent = String(conv.unread_count);
      bottom.append(badge);
    } else if (conv.is_replied && conv.status === 'open') {
      const repliedChip = document.createElement('span');
      repliedChip.className = 'replied-chip';
      repliedChip.textContent = '✓ ตอบแล้ว';
      bottom.append(repliedChip);
    }

    if (matchBox) {
      card.append(top, matchBox, bottom);
    } else {
      card.append(top, preview, bottom);
    }
    card.addEventListener('click', (ev) => {
      if (state.bulkSelectMode) {
        ev.preventDefault();
        if (ev.shiftKey && state.bulkLastClickedIdx >= 0 && state.bulkLastClickedIdx < state.conversations.length) {
          const from = Math.min(state.bulkLastClickedIdx, convIdx);
          const to = Math.max(state.bulkLastClickedIdx, convIdx);
          for (let i = from; i <= to; i += 1) {
            state.bulkSelectedIds.add(state.conversations[i].id);
          }
        } else if (state.bulkSelectedIds.has(conv.id)) {
          state.bulkSelectedIds.delete(conv.id);
        } else {
          state.bulkSelectedIds.add(conv.id);
        }
        state.bulkLastClickedIdx = convIdx;
        updateBulkSelectBarUI();
        renderConversations();
        return;
      }
      selectConversation(conv.id, { focusMessageId: conv.matched_message?.id || null });
    });
    return card;
  });

  els.conversationList.replaceChildren(...nodes);
  if (state.bulkSelectMode) updateBulkSelectBarUI();
}

function renderActiveChat(conv) {
  state.activeConversation = conv || null;

  if (!conv) {
    els.chatEmptyState.classList.remove('hidden');
    els.chatWorkspace.classList.add('hidden');
    els.infoPanel.classList.add('hidden');
    closeInfoDrawer();
    els.collisionBanner.classList.add('hidden');
    if (els.typingIndicatorBar) els.typingIndicatorBar.classList.add('hidden');
    hideSlashMenu();
    return;
  }

  els.chatEmptyState.classList.add('hidden');
  els.chatWorkspace.classList.remove('hidden');
  els.infoPanel.classList.remove('hidden');

  els.chatCustomerAvatar.textContent = (conv.customer_name || '?').slice(0, 2);
  els.chatCustomerName.replaceChildren(document.createTextNode(conv.customer_name));
  const headTierBadge = createCrmTierBadge(conv.customer_tier);
  if (headTierBadge) {
    headTierBadge.style.marginLeft = '6px';
    els.chatCustomerName.append(headTierBadge);
  }
  els.chatChannelPill.className = `channel-pill ${conv.platform}`;
  els.chatChannelPill.textContent = `${conv.platform === 'line' ? 'LINE' : 'FB'} ${conv.shop_code} · ${conv.channel_name}`;

  // Apply per-shop custom theme color to chat frame, message box, send button & agent bubbles
  const activeShopColor = getChannelThemeColor(conv.channel_id, conv.channel_theme_color);
  if (activeShopColor) {
    els.chatWorkspace.classList.add('has-shop-theme');
    els.chatWorkspace.style.setProperty('--shop-accent', activeShopColor);
    applyShopPillTheme(els.chatChannelPill, activeShopColor);
  } else {
    els.chatWorkspace.classList.remove('has-shop-theme');
    els.chatWorkspace.style.removeProperty('--shop-accent');
    applyShopPillTheme(els.chatChannelPill, null);
  }

  const policy = conv.policy;
  els.chatPolicyBanner.textContent = policy ? policy.label : '';
  els.chatPolicyBanner.className = 'policy-text';
  if (policy?.mode === 'line_reply' || policy?.mode === 'fb_standard') {
    els.chatPolicyBanner.classList.add('free');
  } else if (policy?.mode === 'line_push' || policy?.mode === 'fb_human_agent' || policy?.mode === 'fb_expired') {
    els.chatPolicyBanner.classList.add('warn');
  }

  els.assignAgentSelect.value = conv.assigned_agent_id || '';
  els.convStatusSelect.value = conv.status;

  const isReplied = Boolean(conv.is_replied);
  els.markRepliedBtn.classList.toggle('replied', isReplied);
  els.markRepliedBtn.textContent = isReplied ? '↩ ย้ายกลับรอตอบ' : '✓ ไม่ต้องตอบ';
  els.markRepliedBtn.title = isReplied
    ? 'คลิกเพื่อย้ายแชทนี้กลับไปที่กล่อง "รอตอบ"'
    : 'คลิกเพื่อเปลี่ยนเป็นอ่านแล้ว/ไม่ต้องตอบ (นำออกจากกล่อง "รอตอบ" โดยไม่ส่งข้อความหาลูกค้า)';

  const isPending = conv.status === 'pending';
  els.escalateBtn.classList.toggle('active', isPending);
  els.escalateBtn.textContent = isPending ? '🚩 อยู่ในต้องดำเนินการ (นำออก)' : '🚩 ต้องดำเนินการ';
  els.escalateBtn.title = isPending
    ? 'คลิกเพื่อนำแชทนี้ออกจากโฟลเดอร์ "ต้องดำเนินการ" กลับไปสถานะเปิดอยู่'
    : 'คลิกเพื่อย้ายแชทนี้ไปโฟลเดอร์ "ต้องดำเนินการ"';

  renderCollisionBanner();
  renderQuickReplies();

  // Find index of the latest customer message to display admin read-status cleanly
  let lastCustomerMsgIdx = -1;
  state.activeMessages.forEach((m, idx) => {
    if (m.sender_type === 'customer') lastCustomerMsgIdx = idx;
  });

  // Render messages (images render directly without a colored chat bubble behind them)
  const activeSearchQ = (state.filter.q || '').trim();
  const chatGalleryItems = [];
  const msgIdToGalleryIdx = new Map();
  for (const gm of state.activeMessages) {
    if (!gm.media_url) continue;
    const isVid = gm.message_type === 'video' || /\.(mp4|mov|m4v|webm)(\?.*)?$/i.test(String(gm.media_url));
    if (isVid || gm.message_type === 'sticker') continue;
    const senderLabel = gm.sender_type === 'customer' ? conv.customer_name : (gm.sender_agent_name || 'แอดมิน');
    msgIdToGalleryIdx.set(gm.id, chatGalleryItems.length);
    chatGalleryItems.push({
      url: gm.media_url,
      caption: `${senderLabel} · ${formatTime(gm.created_at)}`,
    });
  }
  const msgNodes = state.activeMessages.map((m, idx) => {
    const row = document.createElement('div');
    row.className = `msg-row ${m.sender_type === 'customer' ? 'customer' : 'agent'}`;
    if (m.id) row.dataset.msgId = m.id;

    const isVideoMsg = Boolean(
      m.media_url &&
      (m.message_type === 'video' || /\.(mp4|mov|m4v|webm)(\?.*)?$/i.test(String(m.media_url)))
    );

    if (m.media_url && isVideoMsg) {
      const vidWrap = document.createElement('div');
      vidWrap.className = 'msg-video-wrap';
      const vid = document.createElement('video');
      vid.className = 'msg-video';
      vid.src = m.media_url;
      vid.controls = true;
      vid.playsInline = true;
      vid.preload = 'metadata';
      vidWrap.append(vid);
      row.append(vidWrap);

      const vidActBar = document.createElement('div');
      vidActBar.className = 'msg-img-actions';

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'msg-img-act-btn';
      dlBtn.textContent = '⬇️ บันทึกวิดีโอ';
      dlBtn.title = 'บันทึกไฟล์วิดีโอลงเครื่อง';
      dlBtn.addEventListener('click', () => {
        const safeCust = String(conv.customer_name || 'video').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
        downloadChatImage(m.media_url, `${safeCust}_${Date.now()}.mp4`);
      });

      const openBtn = document.createElement('a');
      openBtn.className = 'msg-img-act-btn';
      openBtn.href = m.media_url;
      openBtn.target = '_blank';
      openBtn.rel = 'noopener noreferrer';
      openBtn.textContent = '↗ เปิดเต็มจอ';
      openBtn.style.textDecoration = 'none';

      vidActBar.append(dlBtn, openBtn);
      row.append(vidActBar);
    } else if (m.media_url) {
      const img = document.createElement('img');
      const isStickerMsg = m.message_type === 'sticker';
      img.className = isStickerMsg ? 'msg-sticker' : 'msg-image';
      img.src = m.media_url;
      img.alt = m.content_text || (isStickerMsg ? 'สติกเกอร์' : 'รูปภาพในแชท');
      img.loading = 'lazy';
      if (!isStickerMsg) {
        const galleryIdx = msgIdToGalleryIdx.has(m.id) ? msgIdToGalleryIdx.get(m.id) : 0;
        img.addEventListener('click', () =>
          openLightbox(m.media_url, {
            allowSubmitSlip: true,
            items: chatGalleryItems,
            index: galleryIdx,
          })
        );
      }
      row.append(img);

      if (!isStickerMsg) {
        const imgActBar = document.createElement('div');
        imgActBar.className = 'msg-img-actions';

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'msg-img-act-btn';
        dlBtn.textContent = '⬇️ บันทึก';
        dlBtn.title = 'บันทึกรูปภาพลงเครื่อง';
        dlBtn.addEventListener('click', () => {
          const safeCust = String(conv.customer_name || 'slip').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
          downloadChatImage(m.media_url, `${safeCust}_${Date.now()}.png`);
        });

        const cpBtn = document.createElement('button');
        cpBtn.type = 'button';
        cpBtn.className = 'msg-img-act-btn';
        cpBtn.textContent = '📋 คัดลอก';
        cpBtn.title = 'คัดลอกรูปลงคลิปบอร์ด แล้ววาง (Cmd/Ctrl+V) ส่งกลุ่มหัวหน้าได้ทันที';
        cpBtn.addEventListener('click', () => copyChatImageToClipboard(m.media_url));

        const slipBtn = document.createElement('button');
        slipBtn.type = 'button';
        slipBtn.className = 'msg-img-act-btn slip';
        slipBtn.textContent = '📌 ส่งตรวจสลิป';
        slipBtn.title = 'สแกน QR กันสลิปซ้ำ และส่งให้หัวหน้าเช็ค Statement';
        slipBtn.addEventListener('click', () => openSubmitSlipDialog(m.media_url));

        imgActBar.append(dlBtn, cpBtn, slipBtn);
        row.append(imgActBar);
      }
    }

    const trimmedText = String(m.content_text || '').trim();
    const isMediaPlaceholder =
      m.media_url &&
      (m.message_type === 'sticker' ||
        (isVideoMsg && /^\[(?:วิดีโอ|ไฟล์แนบ)[^\]]*\]$/.test(trimmedText)) ||
        ['[รูปภาพจากลูกค้า]', '[รูปภาพ]', '[แนบรูปภาพ]', '[ส่งรูปภาพ]', '[วิดีโอจากลูกค้า]'].includes(trimmedText));
    if (trimmedText && !isMediaPlaceholder) {
      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble';
      if (activeSearchQ) {
        appendHighlightedText(bubble, m.content_text, activeSearchQ);
      } else {
        bubble.textContent = m.content_text;
      }
      row.append(bubble);

      // Legacy MP4/video message sent before video download was enabled -> offer 1-click on-demand fetch from LINE
      const isLegacyUnfetchedVideo =
        !m.media_url &&
        m.sender_type === 'customer' &&
        (m.message_type === 'video' || /\.(mp4|mov|m4v|webm)\b/i.test(trimmedText));
      if (isLegacyUnfetchedVideo && m.id) {
        const fetchBtn = document.createElement('button');
        fetchBtn.type = 'button';
        fetchBtn.className = 'msg-video-fetch-btn';
        fetchBtn.textContent = '🎬 โหลดวิดีโอมาเล่น';
        fetchBtn.title = 'ดึงไฟล์วิดีโอจาก LINE มาเล่นในหน้าแชททันที';
        fetchBtn.addEventListener('click', async () => {
          fetchBtn.disabled = true;
          fetchBtn.textContent = '⏳ กำลังโหลดวิดีโอ...';
          try {
            const res = await api(`/api/messages/${m.id}/fetch-media`, { method: 'POST' });
            if (res.mediaUrl) {
              m.media_url = res.mediaUrl;
              m.message_type = 'video';
              renderActiveChat(conv);
              showToast('🎬 โหลดวิดีโอเรียบร้อย กดเล่นได้เลย!');
            }
          } catch (err) {
            fetchBtn.disabled = false;
            fetchBtn.textContent = '🎬 โหลดวิดีโอมาเล่น';
            showToast(err.message || 'โหลดวิดีโอไม่สำเร็จ');
          }
        });
        row.append(fetchBtn);
      }

      // Auto-detect Soi Dao / Lucky Wheel claim codes (SD-..., APPG-D06-..., 4KG-D01-M-...) for 1-click popup check
      if (hasUserPerm(state.currentUser, 'can_use_soidao')) {
        const uniqueCodes = extractSoidaoCodes(trimmedText).slice(0, 4);
        if (uniqueCodes.length > 0) {
          const pillsWrap = document.createElement('div');
          pillsWrap.className = 'msg-soidao-pills';
          for (const sdCode of uniqueCodes) {
            const matchedSite = findSoidaoSiteByQuery(sdCode);
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'msg-soidao-pill';
            const prefixTag = matchedSite && (state.soidaoSites || []).length > 1 ? `[${matchedSite.prefix || matchedSite.label}] ` : '';
            pill.textContent = `🌟 ${prefixTag}เช็ครหัส ${sdCode}`;
            pill.title = `เปิด Popup เช็คสถานะ ล็อกเคส และเติมเครดิตทันที${matchedSite ? ` (${matchedSite.label})` : ''}`;
            pill.addEventListener('click', () => openSoidaoPopup(sdCode, matchedSite?.id || ''));
            pillsWrap.append(pill);
          }
          row.append(pillsWrap);
        }
      }
    }

    if (m.sender_type === 'agent' && m.raw_payload) {
      let parsedRaw = m.raw_payload;
      if (typeof parsedRaw === 'string') {
        try { parsedRaw = JSON.parse(parsedRaw); } catch { parsedRaw = null; }
      }
      const sentQbs = Array.isArray(parsedRaw?.quickReplyButtons) ? parsedRaw.quickReplyButtons : [];
      if (sentQbs.length > 0) {
        const qbRow = document.createElement('div');
        qbRow.className = 'msg-qr-sent-pills';
        for (const label of sentQbs) {
          const sp = document.createElement('span');
          sp.className = 'msg-qr-sent-pill';
          sp.textContent = `⚡ ${label}`;
          qbRow.append(sp);
        }
        row.append(qbRow);
      }
    }

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const who = m.sender_type === 'customer' ? conv.customer_name : (m.sender_agent_name || 'แอดมิน');
    meta.append(document.createTextNode(`${who} · ${formatTime(m.created_at)}`));
    if (m.delivery_method) {
      meta.title = `ช่องทางส่ง: ${m.delivery_method}`;
      if (m.sender_type === 'agent' && (m.delivery_method === 'line_reply' || m.delivery_method === 'line_push')) {
        const dmPill = document.createElement('span');
        const isFree = m.delivery_method === 'line_reply';
        dmPill.textContent = isFree ? 'ฟรี' : 'Push';
        dmPill.title = isFree ? 'ส่งด้วย LINE Reply API (ฟรี 0 โควตา)' : 'ส่งด้วย LINE Push API (นับโควตา)';
        dmPill.style.cssText = isFree
          ? 'margin-left:5px;padding:0 5px;border-radius:999px;font-size:10px;font-weight:700;background:#dcfce7;color:#15803d;'
          : 'margin-left:5px;padding:0 5px;border-radius:999px;font-size:10px;font-weight:700;background:#ffedd5;color:#c2410c;';
        meta.append(dmPill);
      }
    }

    // Read receipt indicator on outbound agent messages
    if (m.sender_type === 'agent') {
      const readTag = document.createElement('span');
      if (m.delivery_status === 'read') {
        readTag.className = 'read-badge read';
        readTag.textContent = '✓✓ อ่านแล้ว';
        readTag.title = 'ลูกค้าเปิดอ่านข้อความนี้แล้ว';
      } else {
        readTag.className = 'read-badge sent';
        readTag.textContent = '✓ ส่งแล้ว';
        readTag.title = conv.platform === 'line'
          ? 'ส่งถึงลูกค้าแล้ว (LINE API ไม่ส่งสัญญาณตอนลูกค้าเปิดอ่าน จะเปลี่ยนเป็น "อ่านแล้ว" เมื่อลูกค้าตอบกลับ)'
          : 'ส่งถึงลูกค้าแล้ว (รอยืนยันการเปิดอ่านจาก Facebook)';
      }
      meta.append(readTag);
    } else if (idx === lastCustomerMsgIdx) {
      // Admin read indicator on latest customer message
      const adminReadTag = document.createElement('span');
      if (Number(conv.unread_count || 0) > 0) {
        adminReadTag.className = 'read-badge unread';
        adminReadTag.textContent = '● ยังไม่อ่าน';
      } else {
        adminReadTag.className = 'read-badge admin-read';
        adminReadTag.textContent = conv.last_read_by_agent_name
          ? `👁 อ่านแล้ว (${conv.last_read_by_agent_name}${conv.last_read_at ? ` · ${formatTime(conv.last_read_at)}` : ''})`
          : '👁 เปิดอ่านแล้ว';
      }
      meta.append(adminReadTag);
    }

    row.append(meta);
    return row;
  });

  const wasNearBottom =
    els.messageList.scrollHeight - els.messageList.scrollTop - els.messageList.clientHeight < 80;
  els.messageList.replaceChildren(...msgNodes);

  let jumpedToMatch = false;
  if (state.focusMessageId) {
    const targetRow = els.messageList.querySelector(`[data-msg-id="${CSS.escape(state.focusMessageId)}"]`);
    state.focusMessageId = null;
    if (targetRow) {
      jumpedToMatch = true;
      state.forceScrollBottom = false;
      targetRow.classList.add('search-jump-highlight');
      requestAnimationFrame(() => {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }
  if (!jumpedToMatch && (wasNearBottom || state.forceScrollBottom)) {
    els.messageList.scrollTop = els.messageList.scrollHeight;
    els.jumpNewMsgBtn.classList.add('hidden');
    state.forceScrollBottom = false;
  }

  // Info panel
  els.infoCustomerName.textContent = conv.customer_name;
  if (
    els.editCustomerNameForm &&
    !els.editCustomerNameForm.classList.contains('hidden') &&
    els.editCustomerNameForm.dataset.convId !== conv.id
  ) {
    els.editCustomerNameForm.classList.add('hidden');
    els.infoCustomerNameView?.classList.remove('hidden');
  }
  els.infoChannelName.textContent = `${conv.channel_name} (${conv.platform.toUpperCase()} ${conv.shop_code})`;
  if (els.crmTierSelect) els.crmTierSelect.value = conv.customer_tier || 'normal';
  if (els.crmUsernameInput) els.crmUsernameInput.value = conv.customer_username || '';
  if (els.crmPhoneInput) els.crmPhoneInput.value = conv.customer_phone || '';
  if (els.crmBankInput) els.crmBankInput.value = conv.customer_bank || '';
  if (els.aiVerifyPanelWrap) {
    els.aiVerifyPanelWrap.classList.toggle('hidden', !state.workspace?.ai_enabled);
  }
  els.customerNotesInput.value = conv.customer_notes || '';
  if (els.infoNoteDot) {
    const hasMeta = Boolean(
      String(conv.customer_notes || '').trim() ||
      String(conv.customer_username || '').trim() ||
      (Array.isArray(conv.tags) && conv.tags.length > 0)
    );
    els.infoNoteDot.classList.toggle('hidden', !hasMeta);
  }

  renderTags(conv);
  syncEvidenceUrlsFromMessages();
  renderEvidencePicker();
  renderAiVerdict();
}

// -----------------------------------------------------------------------------
// 6. Campaigns, Gift Vouchers (.xls) & AI Evidence Verification
// -----------------------------------------------------------------------------
function renderCampaignSelectors() {
  const prevVerifyVal = els.verifyCampaignSelect.value;
  const prevManageVal = els.campManageSelect.value;

  const makeOpts = () =>
    state.campaigns.map((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.name} (เหลือ ${c.available_vouchers}/${c.total_vouchers})`;
      return opt;
    });

  els.verifyCampaignSelect.replaceChildren(...makeOpts());
  els.campManageSelect.replaceChildren(...makeOpts());

  if (prevVerifyVal && state.campaigns.some((c) => c.id === prevVerifyVal)) {
    els.verifyCampaignSelect.value = prevVerifyVal;
  }
  if (prevManageVal && state.campaigns.some((c) => c.id === prevManageVal)) {
    els.campManageSelect.value = prevManageVal;
  }

  const aiAllowed = !state.workspace || state.workspace.ai_enabled !== false;
  if (!aiAllowed) {
    els.aiProviderBadge.textContent = '🔒 Pro Add-on';
    els.aiProviderBadge.classList.remove('live');
    els.mockAiScenarioSelect.classList.add('hidden');
  } else {
    els.aiProviderBadge.textContent = state.geminiEnabled ? 'AI พร้อมใช้' : 'AI ทดสอบ';
    els.aiProviderBadge.classList.toggle('live', state.geminiEnabled);
    els.mockAiScenarioSelect.classList.toggle('hidden', state.geminiEnabled);
  }
}

function getCustomerEvidenceImages() {
  return state.activeMessages
    .filter((m) => m.sender_type === 'customer' && m.media_url && m.message_type !== 'sticker')
    .map((m) => m.media_url);
}

function syncEvidenceUrlsFromMessages() {
  const customerImgs = getCustomerEvidenceImages();
  // Keep previously selected URLs that still exist; auto-select any newly arrived customer images
  const next = new Set();
  for (const url of customerImgs) {
    next.add(url);
  }
  state.selectedEvidenceUrls = next;
}

function renderEvidencePicker() {
  const urls = getCustomerEvidenceImages();
  els.evidenceSelectedCount.textContent = `${state.selectedEvidenceUrls.size} / ${urls.length} รูป`;
  els.runAiVerifyBtn.disabled = state.selectedEvidenceUrls.size === 0 || state.campaigns.length === 0;
  if (els.runManualFallbackBtn) {
    els.runManualFallbackBtn.disabled = state.selectedEvidenceUrls.size === 0 || state.campaigns.length === 0;
  }

  if (urls.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'evidence-empty';
    empty.textContent = state.isProduction
      ? 'ยังไม่มีรูปภาพที่ลูกค้าส่งมาในห้องนี้'
      : 'ยังไม่มีรูปภาพที่ลูกค้าส่งมาในห้องนี้ (ลองส่งรูปจำลองผ่าน Simulator)';
    els.evidenceThumbGrid.replaceChildren(empty);
    return;
  }

  const nodes = urls.map((url) => {
    const isSel = state.selectedEvidenceUrls.has(url);
    const wrap = document.createElement('button');
    wrap.type = 'button';
    wrap.className = `evidence-thumb-item${isSel ? ' selected' : ''}`;
    wrap.title = isSel ? 'คลิกเพื่อเอาออกจากการตรวจ' : 'คลิกเพื่อรวมรูปนี้เข้าชุดตรวจ';

    const img = document.createElement('img');
    img.src = url;
    img.alt = 'รูปหลักฐานลูกค้า';
    wrap.append(img);

    if (isSel) {
      const check = document.createElement('span');
      check.className = 'evidence-thumb-check';
      check.textContent = '✓';
      wrap.append(check);
    }

    wrap.addEventListener('click', () => {
      if (state.selectedEvidenceUrls.has(url)) {
        state.selectedEvidenceUrls.delete(url);
      } else {
        state.selectedEvidenceUrls.add(url);
      }
      renderEvidencePicker();
    });
    return wrap;
  });

  els.evidenceThumbGrid.replaceChildren(...nodes);
}

async function loadConversationSubmissions(conversationId) {
  const data = await api(`/api/conversations/${conversationId}/submissions`);
  state.activeSubmissions = data.submissions || [];
  renderAiVerdict();
}

function renderAiVerdict() {
  const selectedCampId = els.verifyCampaignSelect.value;
  const latest =
    state.activeSubmissions.find((s) => !selectedCampId || s.campaign_id === selectedCampId) ||
    state.activeSubmissions[0] ||
    null;

  if (!latest) {
    els.aiVerdictContainer.classList.add('hidden');
    els.aiVerdictContainer.replaceChildren();
    return;
  }

  els.aiVerdictContainer.className = `ai-verdict-container ${latest.ai_verdict}`;
  els.aiVerdictContainer.replaceChildren();

  const header = document.createElement('div');
  header.className = 'verdict-header';
  const title = document.createElement('strong');
  title.style.fontSize = '12px';
  title.textContent =
    latest.ai_verdict === 'pass'
      ? '🟢 ผ่านเกณฑ์ (ไม่พบ Fraud)'
      : latest.ai_verdict === 'fraud'
        ? '🔴 พบความเสี่ยง Fraud / ซ้ำ'
        : '🟡 ยังไม่ถึงเกณฑ์ 90%';

  const score = document.createElement('span');
  score.className = `verdict-score ${latest.ai_verdict}`;
  score.textContent = `${latest.ai_confidence}%`;
  header.append(title, score);

  const summary = document.createElement('div');
  summary.className = 'verdict-summary';
  summary.textContent = latest.ai_summary;

  const list = document.createElement('ul');
  list.className = 'verdict-checklist';
  for (const item of latest.ai_checklist || []) {
    const li = document.createElement('li');
    li.textContent = `${item.passed ? '✅' : '❌'} ${item.label}: ${item.detail}`;
    list.append(li);
  }

  els.aiVerdictContainer.append(header, summary, list);

  if (latest.extracted_fb_name) {
    const fbMeta = document.createElement('div');
    fbMeta.style.fontSize = '11px';
    fbMeta.style.color = '#475569';
    fbMeta.textContent = `👤 บัญชี FB ในหลักฐาน: ${latest.extracted_fb_name}`;
    els.aiVerdictContainer.append(fbMeta);
  }

  if (latest.status === 'approved' && latest.voucher_code) {
    const issued = document.createElement('div');
    issued.className = 'issued-code-box';
    issued.innerHTML = `<span style="font-size:11px;color:#047857;">✅ มอบโค้ด Gift Voucher แล้ว (1 code/1 time)</span>`;
    const codeStrong = document.createElement('strong');
    codeStrong.textContent = latest.voucher_code;
    issued.append(codeStrong);
    els.aiVerdictContainer.append(issued);
    return;
  }

  if (latest.status === 'rejected') {
    const rej = document.createElement('div');
    rej.style.fontSize = '11.5px';
    rej.style.color = '#b91c1c';
    rej.style.fontWeight = '600';
    rej.textContent = 'รายการนี้ถูกปฏิเสธแล้ว (กดตรวจใหม่เมื่อลูกค้าส่งรูปเพิ่ม)';
    els.aiVerdictContainer.append(rej);
    return;
  }

  // Action buttons for Admin (Human-in-the-loop Gate: >= 90% & no fraud unlocks Approve)
  const actions = document.createElement('div');
  actions.className = 'verdict-actions';

  const canApprove =
    latest.ai_verdict === 'pass' &&
    latest.ai_confidence >= (latest.min_confidence || 90) &&
    (!latest.fraud_flags || latest.fraud_flags.length === 0);

  const approveBtn = document.createElement('button');
  approveBtn.type = 'button';
  approveBtn.className = 'btn btn-approve full-width compact';
  approveBtn.disabled = !canApprove;
  approveBtn.textContent = canApprove
    ? '🎁 อนุมัติ & ส่งโค้ด Gift Voucher'
    : '🔒 ล็อกการแจกโค้ด (ต้อง ≥ 90% & ไม่ Fraud)';
  approveBtn.addEventListener('click', async () => {
    try {
      approveBtn.disabled = true;
      const res = await api(`/api/submissions/${latest.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ agentId: state.currentAgentId }),
      });
      showToast(`🎁 แจกโค้ด ${res.voucher.code} สำเร็จ (1 code / 1 time)`);
      await loadConversationSubmissions(state.activeConversationId);
      await loadConversations();
    } catch (err) {
      approveBtn.disabled = false;
      showToast(`แจกโค้ดไม่สำเร็จ: ${err.message}`);
    }
  });
  actions.append(approveBtn);

  if (!canApprove) {
    const noFraud = !latest.fraud_flags || latest.fraud_flags.length === 0;
    if (state.currentUser?.is_manager && noFraud) {
      const overrideBtn = document.createElement('button');
      overrideBtn.type = 'button';
      overrideBtn.className = 'btn btn-voucher full-width compact';
      overrideBtn.textContent = '🛡 Supervisor อนุมัติแจกโค้ด (Manual Override)';
      overrideBtn.addEventListener('click', async () => {
        try {
          overrideBtn.disabled = true;
          const res = await api(`/api/submissions/${latest.id}/approve`, {
            method: 'POST',
            body: JSON.stringify({ agentId: state.currentAgentId, allowOverride: true }),
          });
          showToast(`🎁 Supervisor อนุมัติแจกโค้ด ${res.voucher.code} สำเร็จ (1 code / 1 time)`);
          await loadConversationSubmissions(state.activeConversationId);
          await loadConversations();
        } catch (err) {
          overrideBtn.disabled = false;
          showToast(`อนุมัติไม่สำเร็จ: ${err.message}`);
        }
      });
      actions.append(overrideBtn);
    }

    const askMoreBtn = document.createElement('button');
    askMoreBtn.type = 'button';
    askMoreBtn.className = 'btn btn-secondary full-width compact';
    askMoreBtn.textContent = '📩 ส่งข้อความขอหลักฐานเพิ่ม';
    askMoreBtn.addEventListener('click', async () => {
      await api(`/api/submissions/${latest.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          agentId: state.currentAgentId,
          notifyText: 'รบกวนส่งภาพหลักฐานการกดไลก์เพจ และภาพแชร์โพสต์แบบเปิดสาธารณะ (เห็นไอคอนลูกโลก 🌐) เพิ่มเติมให้ครบถ้วนนะครับ',
        }),
      });
      showToast('ส่งข้อความขอหลักฐานเพิ่มเรียบร้อย');
      await loadConversationSubmissions(state.activeConversationId);
    });

    const escBtn = document.createElement('button');
    escBtn.type = 'button';
    escBtn.className = 'btn btn-escalate full-width compact';
    escBtn.textContent = '🚩 ส่งไปโฟลเดอร์ "ต้องดำเนินการ"';
    escBtn.addEventListener('click', async () => {
      await api(`/api/submissions/${latest.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ agentId: state.currentAgentId, escalate: true }),
      });
      showToast('ย้ายเคสไปโฟลเดอร์ "🚩 ต้องดำเนินการ" แล้ว');
      await loadConversationSubmissions(state.activeConversationId);
    });

    actions.append(askMoreBtn, escBtn);
  }

  els.aiVerdictContainer.append(actions);
}

async function loadCampaignVouchers(campaignId) {
  if (!campaignId) return;
  const data = await api(`/api/campaigns/${campaignId}/vouchers`);
  const camp = data.campaign;
  els.statAvailable.textContent = String(camp?.available_vouchers ?? 0);
  els.statClaimed.textContent = String(camp?.claimed_vouchers ?? 0);
  els.statTotal.textContent = String(camp?.total_vouchers ?? 0);
  els.exportXlsLink.href = `/api/campaigns/${campaignId}/vouchers/export.xls`;

  const rows = (data.vouchers || []).map((v) => {
    const tr = document.createElement('tr');
    const tdCode = document.createElement('td');
    tdCode.className = 'mono';
    tdCode.textContent = v.code;

    const tdVal = document.createElement('td');
    tdVal.textContent = v.reward_value || '-';

    const tdStatus = document.createElement('td');
    const st = document.createElement('span');
    st.className = `vch-status ${v.status}`;
    st.textContent = v.status === 'claimed' ? 'แจกแล้ว (1/1)' : 'พร้อมแจก';
    tdStatus.append(st);

    const tdCust = document.createElement('td');
    tdCust.textContent = v.customer_name
      ? `${v.customer_name} (${v.platform?.toUpperCase() || ''} ${v.shop_code || ''})`
      : '-';

    const tdScore = document.createElement('td');
    tdScore.textContent = v.ai_confidence != null ? `${v.ai_confidence}%` : '-';

    const tdTime = document.createElement('td');
    tdTime.textContent = v.claimed_at ? `${v.agent_name || ''} · ${formatTime(v.claimed_at)}` : '-';

    tr.append(tdCode, tdVal, tdStatus, tdCust, tdScore, tdTime);
    return tr;
  });

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.style.textAlign = 'center';
    td.style.color = '#64748b';
    td.textContent = 'ยังไม่มีโค้ดในกิจกรรมนี้ กรุณานำเข้าไฟล์ .xls';
    tr.append(td);
    els.voucherTableBody.replaceChildren(tr);
    return;
  }

  els.voucherTableBody.replaceChildren(...rows);
}

function renderSimImagePreviews() {
  els.simClearImagesBtn.classList.toggle('hidden', state.simImageUrls.length === 0);
  els.simImagePreviewList.replaceChildren(
    ...state.simImageUrls.map((url) => {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'รูปหลักฐานจำลอง';
      return img;
    })
  );
}

async function generateAndUploadMockProof(title, subtitle, bg) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 480, 320);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(24, 24, 432, 272);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(title, 44, 100);
  ctx.fillStyle = '#2563eb';
  ctx.font = '20px sans-serif';
  ctx.fillText(subtitle, 44, 150);
  ctx.fillStyle = '#64748b';
  ctx.font = '15px monospace';
  ctx.fillText(`Proof ID: ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 44, 240);
  const dataUrl = canvas.toDataURL('image/png');
  const uploaded = await api('/api/uploads', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  return uploaded.url;
}

function renderTags(conv) {
  const tags = Array.isArray(conv.customer_tags) ? conv.customer_tags : [];
  els.infoTagsContainer.replaceChildren(
    ...tags.map((tag) => {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.textContent = tag;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = '×';
      removeBtn.ariaLabel = `ลบแท็ก ${tag}`;
      removeBtn.addEventListener('click', async () => {
        const nextTags = tags.filter((t) => t !== tag);
        await updateActiveConvMeta({ tags: nextTags });
      });
      chip.append(removeBtn);
      return chip;
    })
  );
}

async function loadConversations({ allowAutoSwitchAll = false } = {}) {
  const params = new URLSearchParams();
  const cleanQ = (state.filter.q || '').trim();
  if (state.filter.platform !== 'all') params.set('platform', state.filter.platform);
  if (state.filter.channelId !== 'all') params.set('channelId', state.filter.channelId);
  if (state.filter.box && state.filter.box !== 'all') params.set('box', state.filter.box);
  if (cleanQ) {
    params.set('q', cleanQ);
    if (state.filter.searchScope && state.filter.searchScope !== 'all') {
      params.set('searchScope', state.filter.searchScope);
    }
  }

  const data = await api(`/api/conversations?${params.toString()}`);

  // When searching from a narrow tab (e.g. รอตอบ = 0) while ทั้งหมด has matches, jump straight to ทั้งหมด!
  if (
    allowAutoSwitchAll &&
    cleanQ &&
    state.filter.box &&
    state.filter.box !== 'all' &&
    (data.conversations || []).length === 0 &&
    Number(data.counts?.all || 0) > 0
  ) {
    state.filter.box = 'all';
    document.querySelectorAll('.tab-btn[data-box]').forEach((b) => {
      b.classList.toggle('active', b.dataset.box === 'all');
    });
    return loadConversations({ allowAutoSwitchAll: false });
  }

  state.conversations = data.conversations;
  if (data.counts) {
    state.counts = data.counts;
    els.tabCountUnreplied.textContent = String(data.counts.unreplied ?? 0);
    els.tabCountPending.textContent = String(data.counts.pending ?? 0);
    els.tabCountReplied.textContent = String(data.counts.replied ?? 0);
    els.tabCountResolved.textContent = String(data.counts.resolved ?? 0);
    els.tabCountAll.textContent = String(data.counts.all ?? 0);
    els.pendingFolderTab.classList.toggle('has-pending', Number(data.counts.pending || 0) > 0);
  }
  syncSearchScopeBarUI();
  renderConversations();
}

function closeActiveConversation() {
  if (!state.activeConversationId) return;
  state.activeConversationId = null;
  state.activeConversation = null;
  state.activeMessages = [];
  state.pendingImages = [];
  state.pendingQueuedBubbles = [];
  state.pendingQuickButtons = [];
  renderPendingImage();
  renderPendingBundleBar();
  els.jumpNewMsgBtn.classList.add('hidden');
  renderActiveChat(null);
  renderConversations();
  reportPresence({ conversationId: null, isTyping: false });
}

async function selectConversation(conversationId, { focusMessageId = null } = {}) {
  state.focusMessageId = focusMessageId || null;
  // If Auto-Batch countdown has queued bubbles for the previous chat, flush them safely before switching!
  if (
    state.activeConversationId &&
    state.activeConversationId !== conversationId &&
    getOrgBundleConfig().mode === 'auto' &&
    (state.pendingQueuedBubbles || []).length > 0
  ) {
    flushPendingBundleNow({ includeComposer: false, targetConvId: bundleTargetConvId || state.activeConversationId });
  } else {
    stopBundleCountdown();
    state.pendingQueuedBubbles = [];
    state.pendingQuickButtons = [];
    bundleTargetConvId = null;
    renderPendingBundleBar();
  }
  state.activeConversationId = conversationId;
  state.forceScrollBottom = true;
  state.pendingImages = [];
  renderPendingImage();
  hideSlashMenu();
  els.jumpNewMsgBtn.classList.add('hidden');
  renderConversations();

  const data = await api(`/api/conversations/${conversationId}/messages`);
  state.activeMessages = data.messages;
  state.activeSubmissions = [];
  renderActiveChat(data.conversation);
  loadConversationSubmissions(conversationId).catch(() => {});
  reportPresence({ conversationId, isTyping: false });

  if (data.conversation.unread_count > 0) {
    await api(`/api/conversations/${conversationId}/read`, { method: 'POST' });
  }
}

async function updateActiveConvMeta(patch) {
  if (!state.activeConversationId) return;
  const data = await api(`/api/conversations/${state.activeConversationId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  renderActiveChat(data.conversation);
  await loadConversations();
}

// -----------------------------------------------------------------------------
// SSE Real-time Stream
// -----------------------------------------------------------------------------
function disconnectSse() {
  if (state.sseSource) {
    state.sseSource.close();
    state.sseSource = null;
  }
}

function connectSse() {
  disconnectSse();
  const es = new EventSource(`/api/events?clientId=${encodeURIComponent(state.clientId)}`);
  state.sseSource = es;

  es.addEventListener('connected', () => {
    els.sseStatus.textContent = '● Live Real-time';
    els.sseStatus.className = 'sse-pill online';
    if (state.activeConversationId) {
      reportPresence({ conversationId: state.activeConversationId, isTyping: false });
    }
  });

  es.addEventListener('message:created', async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.channels) {
      state.channels = filterChannelsForCurrentUser(payload.channels);
      renderChannels();
    }
    const convChannelId = payload.conversation?.channel_id;
    const canSeeThisConv =
      !state.currentUser ||
      hasUserPerm(state.currentUser, 'can_see_all_channels') ||
      (state.currentUser.channel_ids || []).includes(convChannelId);

    if (!canSeeThisConv) return;
    await loadConversations();

    const isCustomerMsg = payload.message?.sender_type === 'customer';
    if (isCustomerMsg) {
      playNotificationSound(payload.conversation?.platform || 'line');
    }

    if (payload.conversation?.id === state.activeConversationId) {
      const isScrolledUp =
        els.messageList.scrollHeight - els.messageList.scrollTop - els.messageList.clientHeight >= 80;
      const data = await api(`/api/conversations/${state.activeConversationId}/messages`);
      state.activeMessages = data.messages;
      renderActiveChat(data.conversation);
      if (isCustomerMsg) {
        if (isScrolledUp) {
          const p = payload.conversation.platform;
          els.jumpNewMsgBtn.className = `jump-new-btn ${p}`;
          els.jumpNewMsgDot.className = `notify-dot ${p}`;
          els.jumpNewMsgText.textContent = p === 'line'
            ? `ข้อความใหม่จาก LINE ${payload.conversation.shop_code} ↓`
            : `ข้อความใหม่จาก Facebook ${payload.conversation.shop_code} ↓`;
        }
        await api(`/api/conversations/${state.activeConversationId}/read`, { method: 'POST' });
      }
    } else if (isCustomerMsg) {
      const conv = payload.conversation;
      showToast(
        `ข้อความใหม่ [${conv.platform === 'line' ? 'LINE' : 'FB'} ${conv.shop_code}] ${conv.customer_name}`,
        {
          platform: conv.platform,
          onClick: () => selectConversation(conv.id),
        }
      );
    }
  });

  es.addEventListener('conversation:updated', async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.channels) {
      state.channels = filterChannelsForCurrentUser(payload.channels);
      renderChannels();
    }
    await loadConversations();
    if (payload.conversation?.id === state.activeConversationId) {
      renderActiveChat(payload.conversation);
    }
  });

  es.addEventListener('channels:updated', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.channels) {
      state.channels = filterChannelsForCurrentUser(payload.channels);
      renderChannels();
      renderConversations();
      if (state.activeConversation) {
        const ch = state.channels.find((c) => c.id === state.activeConversation.channel_id);
        if (ch) {
          state.activeConversation.channel_theme_color = ch.theme_color || null;
          state.activeConversation.channel_name = ch.name;
          renderActiveChat(state.activeConversation);
        }
      }
      if (els.manageChannelsDialog.open) {
        renderManageChannelsList();
      }
    } else if (payload.reason === 'auto_paused' || payload.reason === 'paused_all' || payload.reason === 'resumed_all') {
      api('/api/channels')
        .then((d) => {
          state.channels = filterChannelsForCurrentUser(d.channels || []);
          renderChannels();
          if (els.manageChannelsDialog?.open) renderManageChannelsList();
        })
        .catch(() => {});
    }
  });

  es.addEventListener('server:status_updated', (event) => {
    const payload = JSON.parse(event.data || '{}');
    if (state.workspace) {
      if (payload.autoPaused === true) {
        state.workspace.auto_paused_at = payload.pausedAt || new Date().toISOString();
        state.workspace.auto_paused_reason = payload.reason || '';
        showToast(`🚨 พักรับ Webhook ทุกร้านค้าแล้ว: ${payload.reason || ''}`);
      } else if (payload.autoPaused === false) {
        state.workspace.auto_paused_at = null;
        state.workspace.auto_paused_reason = '';
        showToast('✅ เปิดรับ Webhook ร้านค้ากลับมาทำงานปกติแล้ว');
      }
    }
    updateServerStatusNavIndicator();
    if (els.serverStatusDialog?.open) {
      loadServerStatus({ nocache: false });
    }
  });

  es.addEventListener('workspace:updated', (event) => {
    const payload = JSON.parse(event.data || '{}');
    if (!payload.workspace || payload.workspace.id !== state.workspace?.id) return;
    const prevEnabled = Boolean(state.workspace?.bundle_enter_enabled);
    const prevDelay = Number(state.workspace?.bundle_delay_sec || 0);
    state.workspace = payload.workspace;
    renderWorkspaceHeader();
    syncComposerBundleModeUI();
    renderPendingBundleBar();
    updateServerStatusNavIndicator();
    if (els.aiVerifyPanelWrap) {
      els.aiVerifyPanelWrap.classList.toggle('hidden', !state.workspace?.ai_enabled);
    }
    const nextEnabled = Boolean(state.workspace?.bundle_enter_enabled);
    const nextDelay = Number(state.workspace?.bundle_delay_sec || 0);
    if (prevEnabled !== nextEnabled || prevDelay !== nextDelay) {
      const label = !nextEnabled
        ? 'ปิด (ส่งทันที)'
        : nextDelay > 0
          ? `มัดรวมอัตโนมัติ ${nextDelay} วินาที`
          : 'มัดรวมกด Enter 2 ที';
      showToast(`📦 อัปเดตโหมดประหยัด LINE Push เป็น: ${label}`);
    }
  });

  es.addEventListener('presence:updated', (event) => {
    const payload = JSON.parse(event.data);
    state.presence = payload.presence || {};
    renderCollisionBanner();
    renderConversations();
  });

  es.addEventListener('quickReplies:updated', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.quickReplies) {
      state.quickReplies = payload.quickReplies;
      renderQuickReplies();
      if (els.manageQuickRepliesDialog.open) {
        renderManageQuickRepliesList();
      }
    }
  });

  es.addEventListener('campaigns:updated', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.campaigns) {
      state.campaigns = payload.campaigns;
      renderCampaignSelectors();
      if (els.campaignsDialog.open && els.campManageSelect.value) {
        loadCampaignVouchers(els.campManageSelect.value).catch(() => {});
      }
    }
  });

  es.addEventListener('submission:updated', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.conversationId === state.activeConversationId) {
      loadConversationSubmissions(state.activeConversationId).catch(() => {});
    }
  });

  es.addEventListener('messages:read', async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.conversationId === state.activeConversationId) {
      const data = await api(`/api/conversations/${state.activeConversationId}/messages`);
      state.activeMessages = data.messages;
      renderActiveChat(data.conversation);
    }
  });

  es.addEventListener('agent:online_updated', (event) => {
    const payload = JSON.parse(event.data);
    if (Array.isArray(payload.onlineAgentIds)) {
      state.onlineAgentIds = new Set(payload.onlineAgentIds);
      if (els.agentsDialog?.open) {
        renderAgentsManagementList();
      }
    }
  });

  es.addEventListener('team:updated', async (event) => {
    const payload = JSON.parse(event.data);
    try {
      await loadTeamBoard();
      if (payload.actorId && payload.actorId !== state.currentUser?.id) {
        const myDept = String(state.currentUser?.department || '').trim().toLowerCase();
        const isAllArea = myDept === 'all_area';
        if (payload.kind === 'announcement_created') {
          const targetDept = String(payload.targetDepartment || '').trim().toLowerCase();
          if (state.currentUser?.is_manager || isAllArea || !targetDept || (myDept && targetDept === myDept)) {
            showToast(`📢 ประกาศใหม่จากหัวหน้า: ${payload.title || ''}`, {
              onClick: () => openTeamBoard('announcements'),
            });
          }
        } else if (payload.kind === 'task_created') {
          const ids = Array.isArray(payload.assignedAgentIds) ? payload.assignedAgentIds : [];
          const dept = String(payload.assignedDepartment || '').trim().toLowerCase();
          const isForMe =
            (!dept && ids.length === 0) ||
            ids.includes(state.currentUser?.id) ||
            (dept && (isAllArea || (myDept && dept === myDept)));
          if (isForMe) {
            showToast(`📋 งานใหม่มอบหมายถึงคุณ: ${payload.title || ''}`, {
              onClick: () => openTeamBoard('tasks'),
            });
          }
        }
      }
    } catch {
      // Ignore background refresh error
    }
  });

  es.addEventListener('slip_check_updated', (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (typeof payload.pendingCount === 'number') {
        state.pendingSlipChecks = payload.pendingCount;
        renderSlipQueueBadge();
      }
      if (els.slipQueueDialog?.open) {
        loadSlipQueue();
      }
      const slip = payload.slip;
      if (!slip) return;
      if (payload.action === 'created' && slip.submitted_by_agent_id !== state.currentUser?.id && state.currentUser?.is_manager) {
        playNotificationSound('line');
        showToast(
          `🧾 มีสลิปใหม่รอตรวจ: ${slip.customer_name || 'ลูกค้า'}${slip.claimed_amount ? ` (${formatBaht(slip.claimed_amount)}฿)` : ''}${slip.duplicate_of_id ? ' ⚠️ ซ้ำ!' : ''}`,
          { onClick: () => openSlipQueueDialog('pending') }
        );
      } else if (payload.action === 'reviewed' && slip.reviewed_by_agent_id !== state.currentUser?.id) {
        const verdictText = slip.status === 'approved' ? '✅ ยอดเข้าจริง' : '❌ ไม่พบยอด/ไม่ผ่าน';
        showToast(
          `🧾 ผลตรวจสลิป (${slip.customer_name || 'ลูกค้า'}): ${verdictText}${slip.review_note ? ` — ${slip.review_note}` : ''}`,
          { onClick: () => openSlipQueueDialog('all') }
        );
      }
    } catch {
      // ignore SSE parse error
    }
  });

  es.addEventListener('session:expired', () => {
    api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    showLoginScreen('เซสชันหมดอายุแล้ว (ระบบบังคับออกจากระบบอัตโนมัติทุก 15 ชม. เพื่อความปลอดภัย) กรุณาเข้าสู่ระบบใหม่');
  });

  es.addEventListener('session:revoked', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.agentId && payload.agentId === state.currentUser?.id) {
      api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      showLoginScreen(
        payload.reason === 'deleted'
          ? 'บัญชีนี้ถูกลบออกจากระบบโดยผู้ดูแล'
          : payload.reason === 'suspended'
            ? 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ'
            : 'บัญชีนี้ถูกบังคับออกจากระบบโดยผู้ดูแล กรุณาเข้าสู่ระบบใหม่'
      );
    }
  });

  es.addEventListener('agent:shops_updated', async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.agentId && payload.agentId === state.currentUser?.id) {
      try {
        await refreshSessionBootstrap();
        await loadConversations();
        showToast(`🏪 ${payload.actorName || 'หัวหน้า'} อัปเดตร้านค้าที่คุณรับผิดชอบแล้ว`);
      } catch {
        // ignore transient refresh failure
      }
    } else if (els.agentsDialog?.open) {
      loadAgentsManagementList().catch(() => {});
    }
  });

  es.addEventListener('roles:updated', (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (Array.isArray(payload.roles)) {
        state.roles = payload.roles;
        if (els.agTabRolesCount) els.agTabRolesCount.textContent = String(state.roles.length);
        if (els.agentsDialog?.open && getRoleMatrixDirtyCells().length === 0) {
          renderRolesList();
        }
      }
    } catch {
      // ignore parse failure
    }
  });

  es.addEventListener('agent:permissions_updated', async (event) => {
    const payload = JSON.parse(event.data);
    const matchesSelf =
      (payload.agentId && payload.agentId === state.currentUser?.id) ||
      (Array.isArray(payload.roleIds) && state.currentUser?.role_id && payload.roleIds.includes(state.currentUser.role_id));
    if (matchesSelf) {
      try {
        await refreshSessionBootstrap();
        showToast(`🌟 ${payload.actorName || 'หัวหน้า'} อัปเดตสิทธิ์การใช้งานของคุณแล้ว`);
      } catch {
        // ignore transient refresh failure
      }
    } else if (els.agentsDialog?.open) {
      loadAgentsManagementList().catch(() => {});
    }
  });

  es.onerror = () => {
    els.sseStatus.textContent = '○ Reconnecting...';
    els.sseStatus.className = 'sse-pill offline';
  };
}

// -----------------------------------------------------------------------------
// 11. Team Board: Shift To-Do List & Team Announcements
// -----------------------------------------------------------------------------
function renderTeamBoardBadges() {
  const unreadAnns = (state.teamAnnouncements || []).filter((a) => !a.acked_by_me).length;
  const openTasks = (state.teamTasks || []).filter((t) => t.status !== 'done').length;
  const totalCount = unreadAnns + openTasks;

  if (els.teamBoardBadge) updateBadge(els.teamBoardBadge, totalCount);
  if (els.miniTeamBoardDot) updateBadge(els.miniTeamBoardDot, totalCount);
  if (els.teamTabTasksCount) els.teamTabTasksCount.textContent = String(openTasks);
  if (els.teamTabAnnCount) {
    els.teamTabAnnCount.textContent = unreadAnns > 0 ? `${unreadAnns} ใหม่` : String((state.teamAnnouncements || []).length);
  }
}

async function loadTeamBoard() {
  const data = await api('/api/team-board');
  state.teamAnnouncements = data.announcements || [];
  state.teamTasks = data.tasks || [];
  renderTeamBoardBadges();
  if (els.teamBoardDialog?.open) {
    renderTeamBoard();
  }
}

function getKnownDepartments() {
  // ONLY return departments actually created by the user in "จัดการฝ่าย / แผนก" (no hardcoded phantom items!)
  return [...new Set((state.departments || []).map((d) => String(d.name || '').trim()).filter(Boolean))];
}

function setTaskAssignMode(mode) {
  state.taskAssignMode = ['all', 'people', 'department'].includes(mode) ? mode : 'all';
  document.querySelectorAll('#taskAssignModePills .team-filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.assignMode === state.taskAssignMode);
  });
  els.taskPeoplePickerWrap?.classList.toggle('hidden', state.taskAssignMode !== 'people');
  els.taskDeptPickerWrap?.classList.toggle('hidden', state.taskAssignMode !== 'department');
}

function populateTeamTaskSelectors() {
  if (els.taskAssigneeCheckboxes) {
    const checkboxes = (state.agents || [])
      .filter((a) => a.is_active)
      .map((a) => {
        const label = document.createElement('label');
        label.className = 'shop-checkbox-label';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = a.id;
        const titleText = a.job_title ? ` (${a.job_title})` : '';
        const deptText = a.department ? ` · ${formatDepartmentLabel(a.department)}` : '';
        label.append(cb, document.createTextNode(`${a.display_name}${titleText}${deptText}`));
        return label;
      });
    els.taskAssigneeCheckboxes.replaceChildren(...checkboxes);
  }
  const depts = getKnownDepartments();
  if (els.taskDeptSelect) {
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = depts.length > 0 ? '— เลือกฝ่ายที่ต้องการมอบหมาย —' : 'ยังไม่ได้สร้างฝ่าย (สร้างได้ที่ ทีม & สิทธิ์)';
    const deptOpts = depts.map((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = `🏢 ${d}`;
      return opt;
    });
    els.taskDeptSelect.replaceChildren(emptyOpt, ...deptOpts);
  }
  if (els.annTargetDeptSelect) {
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = '👥 ทุกคนในทีม';
    const deptOpts = depts.map((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = `🏢 เฉพาะแผนก: ${d}`;
      return opt;
    });
    els.annTargetDeptSelect.replaceChildren(allOpt, ...deptOpts);
  }
  if (els.taskChannelSelect) {
    const anyOpt = document.createElement('option');
    anyOpt.value = '';
    anyOpt.textContent = 'ทุกร้าน / ไม่ระบุร้าน';
    const opts = (state.channels || []).map((ch) => {
      const opt = document.createElement('option');
      opt.value = ch.id;
      opt.textContent = `[${ch.platform.toUpperCase()} ${ch.shop_code}] ${ch.name}`;
      return opt;
    });
    els.taskChannelSelect.replaceChildren(anyOpt, ...opts);
  }
}

function switchTeamBoardTab(tabName) {
  state.teamBoardTab = tabName === 'announcements' ? 'announcements' : 'tasks';
  els.teamTabTasksBtn?.classList.toggle('active', state.teamBoardTab === 'tasks');
  els.teamTabAnnBtn?.classList.toggle('active', state.teamBoardTab === 'announcements');
  els.teamTasksPanel?.classList.toggle('hidden', state.teamBoardTab !== 'tasks');
  els.teamAnnouncementsPanel?.classList.toggle('hidden', state.teamBoardTab !== 'announcements');
}

async function openTeamBoard(initialTab = null) {
  if (initialTab) {
    switchTeamBoardTab(initialTab);
  } else {
    const hasUnreadAnn = (state.teamAnnouncements || []).some((a) => !a.acked_by_me);
    switchTeamBoardTab(hasUnreadAnn ? 'announcements' : 'tasks');
  }
  els.newTaskForm?.classList.add('hidden');
  els.newAnnForm?.classList.add('hidden');
  populateTeamTaskSelectors();
  if (!els.teamBoardDialog.open) {
    openWorkspacePage(els.teamBoardDialog, els.openTeamBoardBtn);
  }
  renderTeamBoard();
  await loadTeamBoard();
}

function renderTeamBoard() {
  renderTeamBoardBadges();
  renderTeamTasks();
  renderTeamAnnouncements();
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentIcon(att) {
  const name = String(att?.name || att?.url || '').toLowerCase();
  const mime = String(att?.mimeType || '').toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) return '📄';
  if (mime.includes('spreadsheet') || mime.includes('excel') || name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) return '📊';
  if (mime.includes('word') || name.endsWith('.docx') || name.endsWith('.doc')) return '📝';
  if (mime.includes('zip') || name.endsWith('.zip')) return '🗜';
  if (mime.includes('text') || name.endsWith('.txt')) return '📃';
  return '📎';
}

function renderPendingBoardAttachments(kind) {
  const list = kind === 'ann' ? state.pendingAnnAttachments : state.pendingTaskAttachments;
  const previewEl = kind === 'ann' ? els.annAttachPreview : els.taskAttachPreview;
  if (!previewEl) return;
  if (!list || list.length === 0) {
    previewEl.classList.add('hidden');
    previewEl.replaceChildren();
    return;
  }
  previewEl.classList.remove('hidden');
  const nodes = list.map((att, idx) => {
    const item = document.createElement('div');
    item.className = `tb-attach-item${att.isImage ? ' is-image' : ''}`;
    if (att.isImage) {
      const img = document.createElement('img');
      img.src = att.url;
      img.alt = att.name || 'รูปแนบ';
      img.title = att.name || 'คลิกดูรูปใหญ่';
      img.style.cursor = 'zoom-in';
      img.addEventListener('click', () => openLightbox(att.url));
      item.append(img);
    } else {
      const icon = document.createElement('span');
      icon.className = 'tb-att-file-icon';
      icon.textContent = getAttachmentIcon(att);
      const meta = document.createElement('div');
      meta.className = 'tb-attach-item-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'tb-attach-item-name';
      nameEl.textContent = att.name || 'ไฟล์แนบ';
      nameEl.title = att.name || '';
      const sizeEl = document.createElement('span');
      sizeEl.className = 'tb-attach-item-size';
      sizeEl.textContent = formatFileSize(att.size);
      meta.append(nameEl, sizeEl);
      item.append(icon, meta);
    }
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'tb-attach-remove';
    rmBtn.setAttribute('aria-label', 'ลบไฟล์แนบ');
    rmBtn.textContent = '×';
    rmBtn.addEventListener('click', () => {
      list.splice(idx, 1);
      renderPendingBoardAttachments(kind);
    });
    item.append(rmBtn);
    return item;
  });
  previewEl.replaceChildren(...nodes);
}

async function uploadBoardAttachmentFiles(fileList, kind) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  const list = kind === 'ann' ? state.pendingAnnAttachments : state.pendingTaskAttachments;
  const btn = kind === 'ann' ? els.annAttachBtn : els.taskAttachBtn;
  const remaining = Math.max(0, 6 - list.length);
  if (remaining === 0) {
    showToast('แนบได้สูงสุด 6 ไฟล์ต่อรายการ');
    return;
  }
  const toUpload = files.slice(0, remaining);
  if (files.length > remaining) {
    showToast(`เลือกได้อีกไม่เกิน ${remaining} ไฟล์ (สูงสุด 6 ไฟล์ต่อรายการ)`);
  }

  const origLabel = btn?.textContent || '📎 แนบรูป / ไฟล์';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ กำลังอัปโหลด...';
  }
  let uploadedCount = 0;
  try {
    for (const file of toUpload) {
      if (file.size > 10 * 1024 * 1024) {
        showToast(`ไฟล์ "${file.name}" ใหญ่เกิน 10 MB`);
        continue;
      }
      const dataUrl = await fileToDataUrl(file);
      const uploaded = await api('/api/uploads/file', {
        method: 'POST',
        body: JSON.stringify({
          dataUrl,
          filename: file.name || 'attachment',
          mimeType: file.type || '',
        }),
      });
      list.push({
        url: uploaded.url,
        name: uploaded.name || file.name || 'ไฟล์แนบ',
        mimeType: uploaded.mimeType || file.type || '',
        size: uploaded.size || file.size || 0,
        isImage: Boolean(uploaded.isImage),
      });
      uploadedCount += 1;
      renderPendingBoardAttachments(kind);
    }
    if (uploadedCount > 0) {
      showToast(`แนบไฟล์สำเร็จ ${uploadedCount} รายการ 📎`);
    }
  } catch (err) {
    showToast(`อัปโหลดไฟล์ไม่สำเร็จ: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  }
}

function renderBoardAttachmentsOnCard(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;
  const wrap = document.createElement('div');
  wrap.className = 'tb-card-attachments';

  for (const att of attachments) {
    if (!att || !att.url) continue;
    const isImg = Boolean(att.isImage) || String(att.mimeType || '').startsWith('image/');
    if (isImg) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tb-att-thumb-btn';
      btn.title = att.name ? `${att.name} (คลิกดูภาพใหญ่)` : 'คลิกดูภาพใหญ่';
      const img = document.createElement('img');
      img.className = 'tb-att-thumb';
      img.src = att.url;
      img.alt = att.name || 'รูปแนบ';
      img.loading = 'lazy';
      btn.append(img);
      btn.addEventListener('click', () => openLightbox(att.url));
      wrap.append(btn);
    } else {
      const link = document.createElement('a');
      link.className = 'tb-att-file';
      link.href = att.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (att.name) link.download = att.name;
      link.title = `เปิด / ดาวน์โหลด ${att.name || 'ไฟล์แนบ'}`;

      const icon = document.createElement('span');
      icon.className = 'tb-att-file-icon';
      icon.textContent = getAttachmentIcon(att);

      const textWrap = document.createElement('div');
      textWrap.className = 'tb-att-file-text';

      const nameEl = document.createElement('span');
      nameEl.className = 'tb-att-file-name';
      nameEl.textContent = att.name || 'ไฟล์แนบ';

      const sizeEl = document.createElement('span');
      sizeEl.className = 'tb-att-file-size';
      sizeEl.textContent = formatFileSize(att.size) || 'คลิกเพื่อเปิดไฟล์';

      textWrap.append(nameEl, sizeEl);
      link.append(icon, textWrap);
      wrap.append(link);
    }
  }
  return wrap.childNodes.length > 0 ? wrap : null;
}

function renderTeamTasks() {
  if (!els.teamTasksList) return;
  const isMgr = hasUserPerm(state.currentUser, 'can_manage_team_board');
  const myId = state.currentUser?.id;
  const myDept = String(state.currentUser?.department || '').trim().toLowerCase();

  const filtered = (state.teamTasks || []).filter((t) => {
    if (state.teamTaskFilter === 'active') return t.status !== 'done';
    if (state.teamTaskFilter === 'done') return t.status === 'done';
    if (state.teamTaskFilter === 'mine') {
      if (t.status === 'done') return false;
      const ids = Array.isArray(t.assigned_agent_ids) ? t.assigned_agent_ids : [];
      const dept = String(t.assigned_department || '').trim().toLowerCase();
      return (!dept && ids.length === 0) || ids.includes(myId) || (dept && (myDept === 'all_area' || (myDept && dept === myDept)));
    }
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '28px';
    empty.style.textAlign = 'center';
    empty.style.color = '#64748b';
    empty.style.fontSize = '13px';
    empty.textContent =
      state.teamTaskFilter === 'done'
        ? 'ยังไม่มีงานที่ทำเสร็จแล้ว'
        : 'ไม่มีงานค้างในหมวดนี้ เยี่ยมมาก! 🎉';
    els.teamTasksList.replaceChildren(empty);
    return;
  }

  const priorityLabels = { high: '🔥 ด่วนมาก', normal: 'ปกติ', low: 'ไม่ด่วน' };
  const statusLabels = { todo: '⏳ รอดำเนินการ', in_progress: '🔵 กำลังทำ', done: '✅ เสร็จแล้ว' };

  const cards = filtered.map((task) => {
    const card = document.createElement('div');
    card.className = `team-card priority-${task.priority || 'normal'}${task.status === 'done' ? ' done' : ''}`;

    const head = document.createElement('div');
    head.className = 'team-card-head';

    const titleWrap = document.createElement('div');
    const titleEl = document.createElement('div');
    titleEl.className = 'team-card-title';
    titleEl.textContent = task.title;
    titleWrap.append(titleEl);

    const pPill = document.createElement('span');
    pPill.className = `team-priority-pill ${task.priority || 'normal'}`;
    pPill.textContent = priorityLabels[task.priority] || 'ปกติ';
    head.append(titleWrap, pPill);

    card.append(head);

    if (task.description) {
      const desc = document.createElement('div');
      desc.className = 'team-card-body';
      desc.textContent = task.description;
      card.append(desc);
    }

    const taskAttsEl = renderBoardAttachmentsOnCard(task.attachments);
    if (taskAttsEl) card.append(taskAttsEl);

    const meta = document.createElement('div');
    meta.className = 'team-card-meta';

    const assigneeChip = document.createElement('span');
    if (task.assigned_department) {
      assigneeChip.className = 'dept-chip';
      assigneeChip.textContent = `🏢 แผนก: ${task.assigned_department}`;
    } else if (Array.isArray(task.assigned_agent_names) && task.assigned_agent_names.length > 0) {
      assigneeChip.className = 'agent-chip';
      assigneeChip.textContent = `👤 ${task.assigned_agent_names.join(', ')}`;
    } else if (task.assigned_agent_name) {
      assigneeChip.className = 'agent-chip';
      assigneeChip.textContent = `👤 ${task.assigned_agent_name}`;
    } else {
      assigneeChip.className = 'agent-chip';
      assigneeChip.textContent = '👥 ทุกคนในทีม';
    }
    meta.append(assigneeChip);

    if (task.channel_id && task.channel_shop_code) {
      const chPill = document.createElement('span');
      chPill.className = `channel-pill ${task.channel_platform || 'line'}`;
      chPill.textContent = `${task.channel_platform === 'facebook' ? 'FB' : 'LINE'} ${task.channel_shop_code}`;
      const taskColor = getChannelThemeColor(task.channel_id, task.channel_theme_color);
      if (taskColor) applyShopPillTheme(chPill, taskColor);
      meta.append(chPill);
    }

    if (task.due_at) {
      const dueEl = document.createElement('span');
      dueEl.textContent = `⏰ กำหนด: ${task.due_at}`;
      meta.append(dueEl);
    }

    const byEl = document.createElement('span');
    byEl.textContent = `สั่งงานโดย ${task.created_by_name || 'หัวหน้า'} · ${formatTime(task.created_at)}`;
    meta.append(byEl);

    if (task.status === 'done' && task.completed_by_name) {
      const doneEl = document.createElement('span');
      doneEl.style.color = '#059669';
      doneEl.style.fontWeight = '600';
      doneEl.textContent = `✓ เสร็จโดย ${task.completed_by_name}${task.completed_at ? ` · ${formatTime(task.completed_at)}` : ''}`;
      meta.append(doneEl);
    }

    card.append(meta);

    const actions = document.createElement('div');
    actions.className = 'team-card-actions';

    const statusSelect = document.createElement('select');
    statusSelect.className = 'select-input compact';
    statusSelect.setAttribute('aria-label', 'เปลี่ยนสถานะงาน');
    for (const [val, label] of Object.entries(statusLabels)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (task.status === val) opt.selected = true;
      statusSelect.append(opt);
    }
    statusSelect.addEventListener('change', async () => {
      try {
        await api(`/api/team-board/tasks/${task.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: statusSelect.value }),
        });
        await loadTeamBoard();
        showToast(`อัปเดตสถานะงานเป็น "${statusLabels[statusSelect.value]}" แล้ว`);
      } catch (err) {
        showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
        await loadTeamBoard();
      }
    });
    actions.append(statusSelect);

    if (task.status !== 'done') {
      const quickDoneBtn = document.createElement('button');
      quickDoneBtn.type = 'button';
      quickDoneBtn.className = 'btn btn-approve compact';
      quickDoneBtn.textContent = '✓ ทำเสร็จแล้ว';
      quickDoneBtn.addEventListener('click', async () => {
        try {
          await api(`/api/team-board/tasks/${task.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'done' }),
          });
          await loadTeamBoard();
          showToast('ทำเครื่องหมายงานเสร็จเรียบร้อย! ✅');
        } catch (err) {
          showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
        }
      });
      actions.append(quickDoneBtn);
    }

    if (isMgr) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger compact';
      delBtn.textContent = 'ลบ';
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`ลบงาน "${task.title}" ใช่หรือไม่?`)) return;
        try {
          await api(`/api/team-board/tasks/${task.id}`, { method: 'DELETE' });
          await loadTeamBoard();
          showToast('ลบรายการงานแล้ว');
        } catch (err) {
          showToast(`ลบไม่สำเร็จ: ${err.message}`);
        }
      });
      actions.append(delBtn);
    }

    card.append(actions);
    return card;
  });

  els.teamTasksList.replaceChildren(...cards);
}

function resetAnnouncementForm(hide = true) {
  state.editingAnnouncementId = null;
  els.newAnnForm?.reset();
  state.pendingAnnAttachments = [];
  renderPendingBoardAttachments('ann');
  if (els.annPinnedInput) els.annPinnedInput.checked = true;
  if (els.annFormHeading) els.annFormHeading.textContent = 'โพสต์ประกาศประชาสัมพันธ์ถึงทีม';
  if (els.annSubmitBtn) els.annSubmitBtn.textContent = 'เผยแพร่ประกาศถึงทีม';
  if (hide) els.newAnnForm?.classList.add('hidden');
}

function startEditAnnouncement(ann) {
  if (!ann || !els.newAnnForm) return;
  populateTeamTaskSelectors();
  state.editingAnnouncementId = ann.id;
  els.annTitleInput.value = ann.title || '';
  els.annBodyInput.value = ann.body || '';
  els.annPrioritySelect.value = ann.priority || 'normal';
  if (els.annTargetDeptSelect) {
    const dept = ann.target_department || '';
    if (dept && !Array.from(els.annTargetDeptSelect.options).some((o) => o.value === dept)) {
      const extraOpt = document.createElement('option');
      extraOpt.value = dept;
      extraOpt.textContent = `🏢 แผนก: ${dept}`;
      els.annTargetDeptSelect.append(extraOpt);
    }
    els.annTargetDeptSelect.value = dept;
  }
  els.annPinnedInput.checked = Boolean(ann.is_pinned);
  state.pendingAnnAttachments = Array.isArray(ann.attachments) ? ann.attachments.map((x) => ({ ...x })) : [];
  renderPendingBoardAttachments('ann');
  if (els.annFormHeading) els.annFormHeading.textContent = '✏️ แก้ไขข้อความประกาศ';
  if (els.annSubmitBtn) els.annSubmitBtn.textContent = '💾 บันทึกการแก้ไข';
  els.newAnnForm.classList.remove('hidden');
  els.newAnnForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  els.annTitleInput.focus();
}

function renderTeamAnnouncements() {
  if (!els.teamAnnouncementsList) return;
  const isMgr = hasUserPerm(state.currentUser, 'can_manage_team_board');
  const list = state.teamAnnouncements || [];

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '28px';
    empty.style.textAlign = 'center';
    empty.style.color = '#64748b';
    empty.style.fontSize = '13px';
    empty.textContent = 'ยังไม่มีประกาศประชาสัมพันธ์ในองค์กรนี้';
    els.teamAnnouncementsList.replaceChildren(empty);
    return;
  }

  const priorityLabels = { urgent: '🚨 ด่วนมาก', important: '⚠️ สำคัญ', normal: '📢 ประกาศทั่วไป' };

  const cards = list.map((ann) => {
    const card = document.createElement('div');
    card.className = `team-card priority-${ann.priority || 'normal'}${ann.is_pinned ? ' pinned' : ''}`;

    const head = document.createElement('div');
    head.className = 'team-card-head';

    const titleEl = document.createElement('div');
    titleEl.className = 'team-card-title';
    titleEl.textContent = `${ann.is_pinned ? '📌 ' : ''}${ann.title}`;

    const pPill = document.createElement('span');
    pPill.className = `team-priority-pill ${ann.priority || 'normal'}`;
    pPill.textContent = priorityLabels[ann.priority] || '📢 ประกาศ';
    head.append(titleEl, pPill);
    card.append(head);

    if (ann.body) {
      const bodyEl = document.createElement('div');
      bodyEl.className = 'team-card-body';
      bodyEl.textContent = ann.body;
      card.append(bodyEl);
    }

    const annAttsEl = renderBoardAttachmentsOnCard(ann.attachments);
    if (annAttsEl) card.append(annAttsEl);

    const meta = document.createElement('div');
    meta.className = 'team-card-meta';
    if (ann.target_department) {
      const deptPill = document.createElement('span');
      deptPill.className = 'dept-chip';
      deptPill.textContent = `🏢 เฉพาะแผนก: ${ann.target_department}`;
      meta.append(deptPill);
    }
    meta.append(document.createTextNode(`โพสต์โดย ${ann.created_by_name || 'หัวหน้า'} · ${formatTime(ann.created_at)}`));
    card.append(meta);

    if (ann.ack_count > 0) {
      const ackList = document.createElement('div');
      ackList.className = 'team-ack-list';
      const names = (ann.acked_by || []).map((x) => x.display_name).join(', ');
      ackList.textContent = `👁 รับทราบแล้ว ${ann.ack_count} คน: ${names}`;
      card.append(ackList);
    }

    const actions = document.createElement('div');
    actions.className = 'team-card-actions';

    if (ann.acked_by_me) {
      const ackedBadge = document.createElement('span');
      ackedBadge.className = 'totp-status-pill on';
      ackedBadge.textContent = '✓ คุณรับทราบแล้ว';
      actions.append(ackedBadge);
    } else {
      const ackBtn = document.createElement('button');
      ackBtn.type = 'button';
      ackBtn.className = 'btn btn-approve compact';
      ackBtn.textContent = '✓ รับทราบประกาศนี้';
      ackBtn.addEventListener('click', async () => {
        try {
          await api(`/api/team-board/announcements/${ann.id}/ack`, { method: 'POST' });
          await loadTeamBoard();
          showToast('บันทึกรับทราบประกาศแล้ว');
        } catch (err) {
          showToast(`ทำรายการไม่สำเร็จ: ${err.message}`);
        }
      });
      actions.append(ackBtn);
    }

    if (isMgr) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary compact';
      editBtn.textContent = '✏️ แก้ไข';
      editBtn.addEventListener('click', () => {
        startEditAnnouncement(ann);
      });

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'btn btn-secondary compact';
      pinBtn.textContent = ann.is_pinned ? 'เลิกปักหมุด' : '📌 ปักหมุด';
      pinBtn.addEventListener('click', async () => {
        try {
          await api(`/api/team-board/announcements/${ann.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ isPinned: !ann.is_pinned }),
          });
          await loadTeamBoard();
        } catch (err) {
          showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger compact';
      delBtn.textContent = 'ลบ';
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`ลบประกาศ "${ann.title}" ใช่หรือไม่?`)) return;
        try {
          await api(`/api/team-board/announcements/${ann.id}`, { method: 'DELETE' });
          if (state.editingAnnouncementId === ann.id) resetAnnouncementForm(true);
          await loadTeamBoard();
          showToast('ลบประกาศเรียบร้อยแล้ว');
        } catch (err) {
          showToast(`ลบไม่สำเร็จ: ${err.message}`);
        }
      });
      actions.append(editBtn, pinBtn, delBtn);
    }

    card.append(actions);
    return card;
  });

  els.teamAnnouncementsList.replaceChildren(...cards);
}

// -----------------------------------------------------------------------------
// 11. Soi Dao Credit Quick Check & Fulfillment Popup (Bridge to Soidao Server)
// -----------------------------------------------------------------------------
function formatBaht(num) {
  return Number(num || 0).toLocaleString('th-TH');
}

function soidaoStatusThai(status) {
  const map = {
    PENDING: '⏳ รอเติมเครดิต',
    LOCKED: '🔒 กำลังดำเนินการ',
    PAID: '✅ เติมเครดิตแล้ว',
    MERGED: '📦 ถูกรวมบิลแล้ว',
    VOIDED: '🚫 ยกเลิกแล้ว',
  };
  return map[status] || status;
}

const SOIDAO_CLAIM_CODE_RE = /\b(?:SD-[A-Z0-9]{2,8}|[A-Z0-9]{2,8}-(?:D|W)\d{1,4})-(?:M-)?[A-Z0-9]{4,12}\b/gi;

function extractSoidaoCodes(text) {
  const matches = String(text || '').match(SOIDAO_CLAIM_CODE_RE) || [];
  return Array.from(new Set(matches.map((m) => m.toUpperCase())));
}

function getSoidaoSites() {
  if (Array.isArray(state.soidaoSites) && state.soidaoSites.length > 0) {
    return state.soidaoSites;
  }
  if (state.soidaoBaseUrl) {
    return [{ id: 'default', label: 'สอยดาวหลัก', prefix: 'APPG', legacyPrefixes: ['SD'], baseUrl: state.soidaoBaseUrl, matchShops: [] }];
  }
  return [];
}

function getActiveSoidaoSite() {
  const sites = getSoidaoSites();
  if (sites.length === 0) return null;
  return sites.find((s) => s.id === state.soidaoActiveSiteId) || sites[0];
}

function findSoidaoSiteByQuery(rawQuery) {
  const sites = getSoidaoSites();
  const q = String(rawQuery || '').trim().toUpperCase();
  if (!q || sites.length === 0) return null;

  const codeMatch = q.match(/^([A-Z0-9]{2,8})-[A-Z0-9]{2,8}-(?:M-)?[A-Z0-9]{4,12}$/);
  if (codeMatch) {
    const pfx = codeMatch[1];
    const exact = sites.find((s) => s.prefix && s.prefix.toUpperCase() === pfx);
    if (exact) return exact;
    const legacy = sites.find((s) => Array.isArray(s.legacyPrefixes) && s.legacyPrefixes.includes(pfx));
    if (legacy) return legacy;
  }

  for (const s of sites) {
    if (s.prefix && q.startsWith(s.prefix.toUpperCase()) && /\d{4,}/.test(q.slice(s.prefix.length))) {
      return s;
    }
  }
  return null;
}

function detectSoidaoSiteForContext(initialCode = '') {
  const sites = getSoidaoSites();
  if (sites.length === 0) return '';

  // 1. Code or prefixed username directly passed
  const byCode = findSoidaoSiteByQuery(initialCode);
  if (byCode) return byCode.id;

  // 2. Active conversation's customer username
  const conv = state.activeConversation;
  if (conv?.customer_username) {
    const byUser = findSoidaoSiteByQuery(conv.customer_username);
    if (byUser) return byUser.id;
  }

  // 3. Match active conversation's channel name / shop code against site matchShops
  const ch = (state.channels || []).find((c) => c.id === conv?.channel_id);
  const haystack = `${conv?.channel_name || ''} ${conv?.shop_code || ''} ${ch?.name || ''} ${ch?.shop_code || ''}`.toLowerCase();
  if (haystack.trim()) {
    for (const s of sites) {
      const tokens = [...(s.matchShops || []), s.prefix ? s.prefix.toLowerCase() : ''].filter(Boolean);
      if (tokens.some((t) => haystack.includes(t))) {
        return s.id;
      }
    }
  }

  // 4. Keep current active site if still valid, else first site
  if (state.soidaoActiveSiteId && sites.some((s) => s.id === state.soidaoActiveSiteId)) {
    return state.soidaoActiveSiteId;
  }
  return sites[0].id;
}

function isSoidaoAltSite(site) {
  const sites = getSoidaoSites();
  if (!site || sites.length <= 1) return false;
  return sites.findIndex((s) => s.id === site.id) % 2 === 1;
}

function syncSoidaoSiteHeaderUI() {
  const sites = getSoidaoSites();
  const active = getActiveSoidaoSite();

  if (els.soidaoActiveBrandBadge) {
    if (active && sites.length > 0) {
      els.soidaoActiveBrandBadge.textContent = `🏷️ ${active.label}`;
      els.soidaoActiveBrandBadge.classList.toggle('brand-alt', isSoidaoAltSite(active));
      els.soidaoActiveBrandBadge.classList.remove('hidden');
    } else {
      els.soidaoActiveBrandBadge.classList.add('hidden');
    }
  }

  if (els.soidaoExternalLink) {
    if (active?.baseUrl) {
      els.soidaoExternalLink.href = `${active.baseUrl}/admin`;
      els.soidaoExternalLink.textContent = sites.length > 1 ? `↗ เปิดหลังบ้าน ${active.prefix || active.label}` : '↗ เปิดเว็บสอยดาว';
      els.soidaoExternalLink.classList.remove('hidden');
    } else {
      els.soidaoExternalLink.classList.add('hidden');
    }
  }

  if (els.soidaoSearchInput) {
    const pfx = active?.prefix || 'APPG';
    els.soidaoSearchInput.placeholder = `วางรหัสเคลม (${pfx}-... หรือ SD-...) หรือกรอกเบอร์โทร 10 หลัก / ยูส ${pfx}...`;
  }

  if (els.soidaoImportTargetLabel && active) {
    els.soidaoImportTargetLabel.textContent = `${active.label}${active.prefix ? ` · Prefix: ${active.prefix}` : ''}`;
  }
  if (els.soidaoImportTargetBanner && active) {
    els.soidaoImportTargetBanner.classList.toggle('brand-alt', isSoidaoAltSite(active));
  }
  if (els.soidaoTabImportBtn) {
    els.soidaoTabImportBtn.classList.toggle('hidden', !state.soidaoCanImport);
  }

  if (els.soidaoSiteSwitcher) {
    if (sites.length <= 1) {
      els.soidaoSiteSwitcher.classList.add('hidden');
      els.soidaoSiteSwitcher.replaceChildren();
    } else {
      const lbl = document.createElement('span');
      lbl.className = 'soidao-site-switcher-label';
      lbl.textContent = '🌐 เว็บกิจกรรม:';
      const btns = sites.map((s, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `soidao-site-btn${s.id === active?.id ? ' active' : ''}${idx % 2 === 1 ? ' brand-alt' : ''}`;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', s.id === active?.id ? 'true' : 'false');
        const icon = s.prefix === '4KG' ? '🎡' : '🌟';
        b.textContent = `${icon} ${s.label}`;
        b.addEventListener('click', () => switchSoidaoSite(s.id, { rerunPhoneLookup: true }));
        return b;
      });
      els.soidaoSiteSwitcher.replaceChildren(lbl, ...btns);
      els.soidaoSiteSwitcher.classList.remove('hidden');
    }
  }
}

function switchSoidaoSite(siteId, { rerunPhoneLookup = false } = {}) {
  const sites = getSoidaoSites();
  if (!sites.some((s) => s.id === siteId)) return;
  const changed = state.soidaoActiveSiteId !== siteId;
  state.soidaoActiveSiteId = siteId;
  syncSoidaoSiteHeaderUI();
  if (!changed) return;

  loadSoidaoSummary();
  if (state.soidaoTab === 'recon') {
    loadSoidaoReconciliation();
  } else if (state.soidaoTab === 'import') {
    state.soidaoImportPreview = null;
    els.soidaoImportPreviewBox?.classList.add('hidden');
    els.soidaoImportPreviewBox?.replaceChildren();
    renderSoidaoImportBrandGuard();
    loadSoidaoImportHistory();
  } else {
    loadSoidaoQueue();
    const curQuery = (els.soidaoSearchInput?.value || '').trim();
    if (rerunPhoneLookup && curQuery && !findSoidaoSiteByQuery(curQuery)) {
      lookupSoidaoClaim(curQuery);
    } else if (rerunPhoneLookup) {
      state.soidaoLastLookup = '';
      els.soidaoLookupResult?.classList.add('hidden');
      els.soidaoLookupResult?.replaceChildren();
    }
  }
}

function soidaoSiteQueryParam() {
  const active = getActiveSoidaoSite();
  return active?.id ? `site=${encodeURIComponent(active.id)}` : '';
}

function renderSoidaoQuickPeerBar() {
  if (!els.soidaoQuickPeerBar) return;
  const conv = state.activeConversation;
  const chips = [];
  if (conv?.customer_username) {
    chips.push({ label: `ยูสในแชท: ${conv.customer_username}`, value: conv.customer_username });
  }
  if (conv?.customer_phone) {
    chips.push({ label: `เบอร์ในแชท: ${conv.customer_phone}`, value: conv.customer_phone });
  }
  const recentCodes = [];
  for (let i = (state.activeMessages || []).length - 1; i >= 0 && recentCodes.length < 3; i -= 1) {
    const matches = extractSoidaoCodes(state.activeMessages[i]?.content_text || '');
    for (const up of matches) {
      if (!recentCodes.includes(up)) recentCodes.push(up);
    }
  }
  for (const code of recentCodes) {
    chips.push({ label: `รหัสในแชท: ${code}`, value: code });
  }

  if (chips.length === 0) {
    els.soidaoQuickPeerBar.classList.add('hidden');
    els.soidaoQuickPeerBar.replaceChildren();
    return;
  }

  const label = document.createElement('span');
  label.textContent = 'ค้นหาด่วนจากแชทนี้:';
  const btns = chips.map((ch) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'soidao-quick-chip';
    b.textContent = ch.label;
    b.addEventListener('click', () => {
      els.soidaoSearchInput.value = ch.value;
      lookupSoidaoClaim(ch.value);
    });
    return b;
  });
  els.soidaoQuickPeerBar.replaceChildren(label, ...btns);
  els.soidaoQuickPeerBar.classList.remove('hidden');
}

function switchSoidaoTab(tab) {
  const allowed = tab === 'import' && state.soidaoCanImport ? 'import' : (tab === 'recon' ? 'recon' : 'lookup');
  state.soidaoTab = allowed;
  els.soidaoTabLookupBtn?.classList.toggle('active', state.soidaoTab === 'lookup');
  els.soidaoTabReconBtn?.classList.toggle('active', state.soidaoTab === 'recon');
  els.soidaoTabImportBtn?.classList.toggle('active', state.soidaoTab === 'import');
  els.soidaoLookupPanel?.classList.toggle('hidden', state.soidaoTab !== 'lookup');
  els.soidaoReconPanel?.classList.toggle('hidden', state.soidaoTab !== 'recon');
  els.soidaoImportPanel?.classList.toggle('hidden', state.soidaoTab !== 'import');
  if (state.soidaoTab === 'recon') {
    loadSoidaoReconciliation();
  } else if (state.soidaoTab === 'import') {
    if (els.soidaoImportDateInput && !els.soidaoImportDateInput.value) {
      els.soidaoImportDateInput.value = getYesterdayBangkokYmd();
    }
    renderSoidaoImportBrandGuard();
    loadSoidaoImportHistory();
  }
}

async function openSoidaoPopup(initialCode = '', preferredSiteId = '') {
  if (!els.soidaoDialog) return;
  if (!hasUserPerm(state.currentUser, 'can_use_soidao')) {
    showToast('คุณไม่มีสิทธิ์ใช้งานระบบเช็คสอยดาว');
    return;
  }

  const preset = String(initialCode || '').trim();
  const targetSiteId = preferredSiteId || detectSoidaoSiteForContext(preset);
  if (targetSiteId) {
    state.soidaoActiveSiteId = targetSiteId;
  }
  syncSoidaoSiteHeaderUI();

  switchSoidaoTab('lookup');
  renderSoidaoQuickPeerBar();

  if (!els.soidaoDialog.open) {
    els.soidaoDialog.showModal();
  }

  if (!state.soidaoEnabled) {
    els.soidaoUnconfiguredBox?.classList.remove('hidden');
    els.soidaoMainContent?.classList.add('hidden');
    return;
  }

  els.soidaoUnconfiguredBox?.classList.add('hidden');
  els.soidaoMainContent?.classList.remove('hidden');

  loadSoidaoSummary();
  loadSoidaoQueue();

  if (preset) {
    els.soidaoSearchInput.value = preset;
    lookupSoidaoClaim(preset);
  } else {
    els.soidaoSearchInput?.focus();
  }
}

async function loadSoidaoSummary() {
  try {
    const siteQs = soidaoSiteQueryParam();
    const data = await api(`/api/soidao/summary${siteQs ? `?${siteQs}` : ''}`);
    const st = data.stats || {};
    if (els.soidaoRoundBadge) {
      els.soidaoRoundBadge.textContent = data.activeWeek?.week_code
        ? `รอบ ${data.activeWeek.week_code}`
        : 'รอบปัจจุบัน';
      els.soidaoRoundBadge.classList.remove('hidden');
    }
    if (els.soidaoStatPending) els.soidaoStatPending.textContent = `${formatBaht(st.pendingCount)} รายการ`;
    if (els.soidaoStatPendingCredit) els.soidaoStatPendingCredit.textContent = `${formatBaht(st.pendingCredit)} เครดิต`;
    if (els.soidaoStatLocked) els.soidaoStatLocked.textContent = `${formatBaht(st.lockedCount)} รายการ`;
    if (els.soidaoStatLockedCredit) els.soidaoStatLockedCredit.textContent = `${formatBaht(st.lockedCredit)} เครดิต`;
    if (els.soidaoStatPaid) els.soidaoStatPaid.textContent = `${formatBaht(st.paidCount)} รายการ`;
    if (els.soidaoStatPaidCredit) els.soidaoStatPaidCredit.textContent = `${formatBaht(st.paidCredit)} เครดิต`;
  } catch (err) {
    showToast(`โหลดสรุปกิจกรรมไม่สำเร็จ: ${err.message}`);
  }
}

async function loadSoidaoQueue() {
  if (!els.soidaoQueueList) return;
  const activeSite = getActiveSoidaoSite();
  const loading = document.createElement('div');
  loading.style.cssText = 'padding:18px;text-align:center;color:#64748b;font-size:12.5px;';
  loading.textContent = `กำลังโหลดคิว${activeSite ? ` (${activeSite.label})` : ''}...`;
  els.soidaoQueueList.replaceChildren(loading);

  try {
    const qs = new URLSearchParams({ status: state.soidaoQueueStatus || 'PENDING', page: '1', pageSize: '20' });
    if (activeSite?.id) qs.set('site', activeSite.id);
    const data = await api(`/api/soidao/claims?${qs.toString()}`);
    const list = data.claims || [];
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:22px;text-align:center;color:#64748b;font-size:12.5px;';
      empty.textContent = 'ไม่มีรายการในหมวดนี้ 🎉';
      els.soidaoQueueList.replaceChildren(empty);
      return;
    }

    const rows = list.map((c) => {
      const row = document.createElement('div');
      row.className = 'soidao-queue-row';
      row.addEventListener('click', () => {
        els.soidaoSearchInput.value = c.claimCode;
        lookupSoidaoClaim(c.claimCode);
      });

      const left = document.createElement('div');
      left.className = 'soidao-queue-left';

      const line1 = document.createElement('div');
      line1.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
      const codeEl = document.createElement('strong');
      codeEl.style.fontSize = '13px';
      codeEl.textContent = `${c.isBundle ? '📦 ' : '⭐ '}${c.claimCode}`;
      const badge = document.createElement('span');
      badge.className = `soidao-status-badge ${c.status}`;
      badge.textContent = soidaoStatusThai(c.status);
      line1.append(codeEl, badge);

      const line2 = document.createElement('div');
      line2.style.cssText = 'font-size:11.5px;color:#64748b;';
      const lockedNote = c.status === 'LOCKED' && c.lockedBy ? ` · ล็อกโดย ${c.lockedBy}` : '';
      const paidNote = c.status === 'PAID' && c.paidBy ? ` · เติมโดย ${c.paidBy}` : '';
      line2.textContent = `${c.memberName || '-'} (${c.phoneFormatted || c.phone || '-'}) · ${c.createdAt || ''}${lockedNote}${paidNote}`;

      left.append(line1, line2);

      const right = document.createElement('div');
      right.className = 'soidao-queue-right';
      const amt = document.createElement('strong');
      amt.style.cssText = 'font-size:15px;color:#059669;';
      amt.textContent = `${formatBaht(c.creditAmount)} ฿`;
      const openBtn = document.createElement('span');
      openBtn.className = 'btn btn-secondary compact';
      openBtn.textContent = 'ตรวจสอบ';
      right.append(amt, openBtn);

      row.append(left, right);
      return row;
    });

    els.soidaoQueueList.replaceChildren(...rows);
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = `โหลดคิวไม่สำเร็จ: ${err.message}`;
    els.soidaoQueueList.replaceChildren(errDiv);
  }
}

function insertSoidaoReplyToChat(claim, siteInfo = null) {
  if (!state.activeConversation || !els.replyInput) {
    showToast('กรุณาเปิดห้องแชทลูกค้าก่อนแทรกข้อความ');
    return;
  }
  const activeSite = siteInfo || getActiveSoidaoSite();
  const campaignName = activeSite?.prefix === '4KG' ? 'วงล้อโชคดี' : 'สอยดาว';
  const msg = `✅ เติมเครดิตกิจกรรม${campaignName} จำนวน ${formatBaht(claim.creditAmount)} เครดิต (รหัส ${claim.claimCode}) ให้ยูส ${claim.memberName || claim.phone} เรียบร้อยแล้วครับ 🎉`;
  els.replyInput.value = msg;
  els.soidaoDialog?.close();
  els.replyInput.focus();
  showToast('แทรกข้อความแจ้งลูกค้าในช่องแชทแล้ว กดส่งได้เลย 💬');
}

function renderSoidaoClaimCard(claim, { mergedIntoClaim = null, bundleChildren = [], phoneOpenClaims = [], phoneOpenTotalCredit = 0, canVoid = false, currentActor = '', siteInfo = null } = {}) {
  const card = document.createElement('div');
  card.className = `soidao-claim-card status-${claim.status}`;
  const cardSite = siteInfo || getActiveSoidaoSite();
  const cardSiteId = cardSite?.id || '';

  const top = document.createElement('div');
  top.className = 'soidao-claim-top';

  const leftHead = document.createElement('div');
  leftHead.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
  if (cardSite && getSoidaoSites().length > 1) {
    const brandTag = document.createElement('span');
    brandTag.className = `soidao-brand-pill${isSoidaoAltSite(cardSite) ? ' brand-alt' : ''}`;
    brandTag.textContent = `🏷️ ${cardSite.label}`;
    leftHead.append(brandTag);
  }
  const codeEl = document.createElement('span');
  codeEl.className = 'soidao-claim-code';
  codeEl.textContent = `${claim.isBundle ? '📦 ' : '⭐ '}${claim.claimCode}`;
  const badge = document.createElement('span');
  badge.className = `soidao-status-badge ${claim.status}`;
  badge.textContent = soidaoStatusThai(claim.status);
  leftHead.append(codeEl, badge);
  if (claim.isBundle) {
    const bTag = document.createElement('span');
    bTag.className = 'soidao-round-pill';
    bTag.textContent = `รวม ${claim.bundleCount} สิทธิ์`;
    leftHead.append(bTag);
  }

  const creditEl = document.createElement('div');
  creditEl.className = 'soidao-credit-amount';
  creditEl.textContent = `${formatBaht(claim.creditAmount)} เครดิต`;

  top.append(leftHead, creditEl);
  card.append(top);

  const meta = document.createElement('div');
  meta.className = 'soidao-claim-meta';
  const fields = [
    `👤 ยูสเซอร์: ${claim.memberName || '-'}`,
    `📱 เบอร์: ${claim.phoneFormatted || claim.phone || '-'}`,
    `🎁 รางวัล: ${claim.emoji ? `${claim.emoji} ` : ''}${claim.prizeTitle || '-'}`,
    `📅 รอบ: ${claim.weekCode || '-'} · ${claim.createdAt || ''}`,
  ];
  for (const f of fields) {
    const sp = document.createElement('span');
    sp.textContent = f;
    meta.append(sp);
  }
  card.append(meta);

  if (claim.status === 'MERGED') {
    const box = document.createElement('div');
    box.className = 'soidao-alert-box danger';
    const msg = document.createElement('div');
    msg.style.fontWeight = '700';
    msg.textContent = `⛔ คำเตือนกันเติมซ้ำ: รหัสนี้ถูกรวมเข้าบิล ${claim.mergedIntoCode || '-'} ไปแล้ว ห้ามเติมเครดิตแยกรายการนี้เด็ดขาด!`;
    box.append(msg);
    if (mergedIntoClaim) {
      const info = document.createElement('div');
      info.style.marginTop = '4px';
      info.textContent = `สถานะบิลรวมปลายทาง (${mergedIntoClaim.claimCode}): ${soidaoStatusThai(mergedIntoClaim.status)} · ยอดรวม ${formatBaht(mergedIntoClaim.creditAmount)} เครดิต`;
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'btn btn-primary compact';
      jumpBtn.style.marginTop = '6px';
      jumpBtn.textContent = `👉 เปิดดูบิลรวม ${mergedIntoClaim.claimCode}`;
      jumpBtn.addEventListener('click', () => {
        els.soidaoSearchInput.value = mergedIntoClaim.claimCode;
        lookupSoidaoClaim(mergedIntoClaim.claimCode);
      });
      box.append(info, jumpBtn);
    }
    card.append(box);
  } else if (claim.status === 'PAID') {
    const box = document.createElement('div');
    box.className = 'soidao-alert-box success';
    box.textContent = `✅ เติมเครดิตเรียบร้อยแล้วโดย "${claim.paidBy || '-'}" เมื่อ ${claim.paidAt || '-'}${claim.payoutRef ? ` · Ref: ${claim.payoutRef}` : ''} — ห้ามเติมซ้ำ!`;
    card.append(box);
  } else if (claim.status === 'VOIDED') {
    const box = document.createElement('div');
    box.className = 'soidao-alert-box danger';
    box.textContent = `🚫 รหัสนี้ถูกยกเลิกโดย "${claim.voidedBy || '-'}" เมื่อ ${claim.voidedAt || '-'} · เหตุผล: ${claim.voidReason || '-'}`;
    card.append(box);
  } else if (claim.status === 'LOCKED') {
    const isMine = claim.lockedBy === currentActor;
    const box = document.createElement('div');
    box.className = `soidao-alert-box ${isMine ? 'info' : 'danger'}`;
    box.textContent = isMine
      ? `🔒 คุณกำลังล็อกเคสนี้อยู่ (หมดล็อก ${claim.lockExpiresDisplay || '-'}) — เติมเครดิตหลังบ้านเสร็จแล้วกรอกยูสยืนยันด้านล่างได้เลย`
      : `⚠️ เคสนี้กำลังถูกล็อกโดย "${claim.lockedBy}" (หมดล็อก ${claim.lockExpiresDisplay || '-'}) — ระวังเติมซ้ำกัน!`;
    card.append(box);
  }

  if (Array.isArray(bundleChildren) && bundleChildren.length > 0) {
    const bBox = document.createElement('div');
    bBox.className = 'soidao-bundle-list';
    const bHead = document.createElement('strong');
    bHead.textContent = `📦 รายการย่อยในบิลรวมนี้ (${bundleChildren.length} สิทธิ์):`;
    bBox.append(bHead);
    for (const ch of bundleChildren) {
      const row = document.createElement('div');
      row.textContent = `• ${ch.claimCode} — ${ch.prizeTitle || ''} (${formatBaht(ch.creditAmount)} เครดิต)`;
      bBox.append(row);
    }
    card.append(bBox);
  }

  const otherOpen = (phoneOpenClaims || []).filter((x) => x.claimCode !== claim.claimCode);
  if (otherOpen.length > 0) {
    const note = document.createElement('div');
    note.className = 'soidao-alert-box info';
    note.textContent = `💡 เบอร์นี้ยังมีบิลค้างรอเติมอื่นอีก ${otherOpen.length} รายการ (รวมค้างทั้งหมด ${formatBaht(phoneOpenTotalCredit)} เครดิต): ${otherOpen.map((x) => `${x.claimCode} (${formatBaht(x.creditAmount)}฿)`).join(', ')}`;
    card.append(note);
  }

  const isActionable = claim.status === 'PENDING' || claim.status === 'LOCKED';
  const lockedByOther = claim.status === 'LOCKED' && claim.lockedBy !== currentActor && !canVoid;

  if (isActionable && !lockedByOther) {
    const payBox = document.createElement('div');
    payBox.className = 'soidao-pay-box';

    const stepHint = document.createElement('div');
    stepHint.style.cssText = 'font-size:12px;font-weight:700;color:#1e293b;';
    stepHint.textContent = claim.status === 'PENDING'
      ? 'ขั้นตอน: กด "🔒 ล็อกเคส" ก่อนเติมหลังบ้าน → แล้วกรอกยูสเซอร์เต็ม (พร้อม Prefix) เพื่อยืนยันเติมเครดิต'
      : 'ขั้นตอนที่ 2: กรอกยูสเซอร์เต็ม (พร้อม Prefix) หลังเติมเครดิตเสร็จแล้วกด "✅ ยืนยันเติมเครดิตแล้ว"';
    payBox.append(stepHint);

    const grid = document.createElement('div');
    grid.className = 'soidao-pay-grid';

    const pfxHint = cardSite?.prefix || 'APPG';
    const userInput = document.createElement('input');
    userInput.type = 'text';
    userInput.className = 'text-input';
    userInput.placeholder = `พิมพ์ยูสเซอร์ยืนยัน (เช่น ${String(claim.memberName || `${pfxHint}08...`).slice(0, 6)}...)`;
    userInput.autocomplete = 'off';

    const refInput = document.createElement('input');
    refInput.type = 'text';
    refInput.className = 'text-input';
    refInput.placeholder = 'หมายเหตุ / Ref หลังบ้าน (ไม่บังคับ)';
    refInput.autocomplete = 'off';

    grid.append(userInput, refInput);
    payBox.append(grid);

    const actionRow = document.createElement('div');
    actionRow.className = 'soidao-action-row';

    if (claim.status === 'PENDING') {
      const lockBtn = document.createElement('button');
      lockBtn.type = 'button';
      lockBtn.className = 'btn btn-primary compact';
      lockBtn.textContent = '🔒 ล็อกเคสรับงาน';
      lockBtn.addEventListener('click', async () => {
        lockBtn.disabled = true;
        try {
          await api('/api/soidao/lock', {
            method: 'POST',
            body: JSON.stringify({ siteId: cardSiteId, claimCode: claim.claimCode }),
          });
          showToast(`🔒 ล็อกเคส ${claim.claimCode} เรียบร้อยแล้ว`);
          await Promise.all([lookupSoidaoClaim(claim.claimCode), loadSoidaoSummary(), loadSoidaoQueue()]);
        } catch (err) {
          showToast(`ล็อกเคสไม่สำเร็จ: ${err.message}`);
          lockBtn.disabled = false;
        }
      });
      actionRow.append(lockBtn);
    }

    if (claim.status === 'LOCKED') {
      const unlockBtn = document.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'btn btn-secondary compact';
      unlockBtn.textContent = '🔓 ปลดล็อก';
      unlockBtn.addEventListener('click', async () => {
        unlockBtn.disabled = true;
        try {
          await api('/api/soidao/unlock', {
            method: 'POST',
            body: JSON.stringify({ siteId: cardSiteId, claimCode: claim.claimCode }),
          });
          showToast(`🔓 ปลดล็อก ${claim.claimCode} แล้ว`);
          await Promise.all([lookupSoidaoClaim(claim.claimCode), loadSoidaoSummary(), loadSoidaoQueue()]);
        } catch (err) {
          showToast(`ปลดล็อกไม่สำเร็จ: ${err.message}`);
          unlockBtn.disabled = false;
        }
      });
      actionRow.append(unlockBtn);
    }

    const payBtn = document.createElement('button');
    payBtn.type = 'button';
    payBtn.className = 'btn btn-approve compact';
    payBtn.textContent = `✅ ยืนยันเติม ${formatBaht(claim.creditAmount)} เครดิตแล้ว`;
    payBtn.addEventListener('click', async () => {
      const confirmUsername = userInput.value.trim();
      if (!confirmUsername) {
        showToast(`กรุณากรอกยูสเซอร์ลูกค้าพร้อม Prefix เพื่อยืนยัน (เช่น ${pfxHint}...)`);
        userInput.focus();
        return;
      }
      payBtn.disabled = true;
      try {
        await api('/api/soidao/pay', {
          method: 'POST',
          body: JSON.stringify({
            siteId: cardSiteId,
            claimCode: claim.claimCode,
            confirmUsername,
            payoutRef: refInput.value.trim(),
          }),
        });
        showToast(`✅ ยืนยันเติม ${formatBaht(claim.creditAmount)} เครดิต (${claim.claimCode}) เรียบร้อย!`);
        await Promise.all([lookupSoidaoClaim(claim.claimCode), loadSoidaoSummary(), loadSoidaoQueue()]);
      } catch (err) {
        showToast(err.message);
        payBtn.disabled = false;
      }
    });
    actionRow.append(payBtn);

    if (canVoid) {
      const voidBtn = document.createElement('button');
      voidBtn.type = 'button';
      voidBtn.className = 'btn btn-danger compact';
      voidBtn.textContent = '🚫 ยกเลิกรหัส (VOID)';
      voidBtn.addEventListener('click', async () => {
        const reason = window.prompt(`ระบุเหตุผลในการยกเลิกรหัส ${claim.claimCode}:`);
        if (!reason || !reason.trim()) return;
        const restoreStars = window.confirm('ต้องการคืนสิทธิ์ + คืนโควตาให้สมาชิกเล่นใหม่ด้วยหรือไม่?\n(กด OK = คืนสิทธิ์, กด Cancel = ยกเลิกอย่างเดียวไม่คืนสิทธิ์)');
        voidBtn.disabled = true;
        try {
          await api('/api/soidao/void', {
            method: 'POST',
            body: JSON.stringify({ siteId: cardSiteId, claimCode: claim.claimCode, reason: reason.trim(), restoreStars }),
          });
          showToast(`🚫 ยกเลิกรหัส ${claim.claimCode} เรียบร้อยแล้ว`);
          await Promise.all([lookupSoidaoClaim(claim.claimCode), loadSoidaoSummary(), loadSoidaoQueue()]);
        } catch (err) {
          showToast(`ยกเลิกไม่สำเร็จ: ${err.message}`);
          voidBtn.disabled = false;
        }
      });
      actionRow.append(voidBtn);
    }

    payBox.append(actionRow);
    card.append(payBox);
  }

  if (claim.status === 'PAID' && state.activeConversation) {
    const replyRow = document.createElement('div');
    replyRow.className = 'soidao-action-row';
    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'btn btn-primary compact';
    sendBtn.textContent = '💬 แทรกข้อความยืนยันเติมเครดิตลงช่องแชทนี้';
    sendBtn.addEventListener('click', () => insertSoidaoReplyToChat(claim, cardSite));
    replyRow.append(sendBtn);
    card.append(replyRow);
  }

  return card;
}

async function lookupSoidaoClaim(rawQuery, explicitSiteId = '') {
  const query = String(rawQuery || '').trim();
  if (!query || !els.soidaoLookupResult) return;

  // Auto-switch UI site tab immediately if query has a brand prefix (e.g. 4KG-... or 4KG08...)
  const autoSite = explicitSiteId
    ? getSoidaoSites().find((s) => s.id === explicitSiteId)
    : findSoidaoSiteByQuery(query);
  if (autoSite && autoSite.id !== state.soidaoActiveSiteId) {
    state.soidaoActiveSiteId = autoSite.id;
    syncSoidaoSiteHeaderUI();
    loadSoidaoSummary();
    loadSoidaoQueue();
  }

  const activeSite = getActiveSoidaoSite();
  state.soidaoLastLookup = query;
  els.soidaoClearSearchBtn?.classList.remove('hidden');
  els.soidaoLookupResult.classList.remove('hidden');

  const loading = document.createElement('div');
  loading.style.cssText = 'padding:14px;text-align:center;color:#64748b;font-size:13px;';
  loading.textContent = `กำลังค้นหา "${query}" จาก ${activeSite?.label || 'เซิร์ฟเวอร์สอยดาว'}...`;
  els.soidaoLookupResult.replaceChildren(loading);

  try {
    const qs = new URLSearchParams({ code: query });
    if (activeSite?.id) qs.set('site', activeSite.id);
    const data = await api(`/api/soidao/lookup?${qs.toString()}`);

    // Sync active tab if backend auto-routed to another site
    if (data.site?.id && data.site.id !== state.soidaoActiveSiteId) {
      state.soidaoActiveSiteId = data.site.id;
      syncSoidaoSiteHeaderUI();
      loadSoidaoSummary();
      loadSoidaoQueue();
    }
    const resolvedSite = data.site || getActiveSoidaoSite();

    if (!data.found) {
      const notFound = document.createElement('div');
      notFound.className = 'soidao-alert-box danger';
      const msgDiv = document.createElement('div');
      msgDiv.textContent = `❌ ไม่พบรหัสเคลมหรือเบอร์โทร "${query}" ใน ${resolvedSite?.label || 'ระบบสอยดาว'} (ห้ามเติมเครดิตจากภาพแคปเด็ดขาด!)`;
      notFound.append(msgDiv);

      const otherSites = getSoidaoSites().filter((s) => s.id !== resolvedSite?.id);
      if (otherSites.length > 0) {
        const row = document.createElement('div');
        row.className = 'soidao-cross-site-row';
        for (const other of otherSites) {
          const tryBtn = document.createElement('button');
          tryBtn.type = 'button';
          tryBtn.className = 'btn btn-secondary compact';
          tryBtn.textContent = `👉 ลองค้นหาใน ${other.label}`;
          tryBtn.addEventListener('click', () => lookupSoidaoClaim(query, other.id));
          row.append(tryBtn);
        }
        notFound.append(row);
      }
      els.soidaoLookupResult.replaceChildren(notFound);
      return;
    }

    if (data.mode === 'EXACT_CODE' && data.claim) {
      const card = renderSoidaoClaimCard(data.claim, {
        mergedIntoClaim: data.mergedIntoClaim,
        bundleChildren: data.bundleChildren,
        phoneOpenClaims: data.phoneOpenClaims,
        phoneOpenTotalCredit: data.phoneOpenTotalCredit,
        canVoid: Boolean(data.canVoid),
        currentActor: data.currentActor || '',
        siteInfo: resolvedSite,
      });
      els.soidaoLookupResult.replaceChildren(card);
      return;
    }

    if (data.mode === 'PHONE') {
      const nodes = [];
      const banner = document.createElement('div');
      banner.className = 'soidao-alert-box info';
      const sitePrefix = resolvedSite && getSoidaoSites().length > 1 ? `[${resolvedSite.label}] ` : '';
      banner.textContent = `📱 ${sitePrefix}พบประวัติของเบอร์ ${data.phoneFormatted || data.phone} ทั้งหมด ${(data.claims || []).length} รายการ · ค้างรอเติม ${(data.phoneOpenClaims || []).length} รายการ (รวม ${formatBaht(data.phoneOpenTotalCredit)} เครดิต)`;
      nodes.push(banner);

      for (const c of (data.claims || []).slice(0, 10)) {
        const row = document.createElement('div');
        row.className = 'soidao-queue-row';
        row.addEventListener('click', () => {
          els.soidaoSearchInput.value = c.claimCode;
          lookupSoidaoClaim(c.claimCode, resolvedSite?.id || '');
        });
        const left = document.createElement('div');
        left.className = 'soidao-queue-left';
        const l1 = document.createElement('div');
        l1.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
        const codeEl = document.createElement('strong');
        codeEl.textContent = `${c.isBundle ? '📦 ' : '⭐ '}${c.claimCode}`;
        const badge = document.createElement('span');
        badge.className = `soidao-status-badge ${c.status}`;
        badge.textContent = soidaoStatusThai(c.status);
        l1.append(codeEl, badge);
        const l2 = document.createElement('div');
        l2.style.cssText = 'font-size:11.5px;color:#64748b;';
        l2.textContent = `${c.memberName || '-'} · ${c.prizeTitle || '-'} · ${c.createdAt || ''}`;
        left.append(l1, l2);

        const right = document.createElement('div');
        right.className = 'soidao-queue-right';
        const amt = document.createElement('strong');
        amt.style.color = '#059669';
        amt.textContent = `${formatBaht(c.creditAmount)} ฿`;
        const btn = document.createElement('span');
        btn.className = 'btn btn-primary compact';
        btn.textContent = 'เปิดจัดการ';
        right.append(amt, btn);
        row.append(left, right);
        nodes.push(row);
      }
      els.soidaoLookupResult.replaceChildren(...nodes);
    }
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = `ค้นหาไม่สำเร็จ: ${err.message}`;
    els.soidaoLookupResult.replaceChildren(errDiv);
  }
}

async function loadSoidaoReconciliation() {
  if (!els.soidaoReconContent) return;
  const activeSite = getActiveSoidaoSite();
  const loading = document.createElement('div');
  loading.style.cssText = 'padding:20px;text-align:center;color:#64748b;font-size:13px;';
  loading.textContent = `กำลังโหลดรายงานกระทบยอดปิดกะ${activeSite ? ` (${activeSite.label})` : ''}...`;
  els.soidaoReconContent.replaceChildren(loading);

  try {
    const siteQs = soidaoSiteQueryParam();
    const data = await api(`/api/soidao/reconciliation${siteQs ? `?${siteQs}` : ''}`);
    const frag = document.createDocumentFragment();

    const h1 = document.createElement('strong');
    h1.style.fontSize = '13px';
    h1.textContent = '👤 ยอดเติมเครดิตแยกตามวัน & แอดมิน (ใช้กระทบยอดปิดกะ)';
    frag.append(h1);

    const byAdmin = data.byAdmin || [];
    if (byAdmin.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:12px;color:#64748b;font-size:12.5px;';
      empty.textContent = 'ยังไม่มีรายการยืนยันเติมเครดิต';
      frag.append(empty);
    } else {
      const tbl = document.createElement('table');
      tbl.className = 'soidao-recon-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const col of ['วันที่ (เวลาไทย)', 'ผู้เติมเครดิต', 'จำนวนบิล', 'ยอดเครดิตรวม']) {
        const th = document.createElement('th');
        th.textContent = col;
        hr.append(th);
      }
      thead.append(hr);
      const tbody = document.createElement('tbody');
      for (const r of byAdmin) {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td'); td1.textContent = r.paid_date_bkk || '-';
        const td2 = document.createElement('td'); td2.style.fontWeight = '700'; td2.textContent = r.paid_by || '-';
        const td3 = document.createElement('td'); td3.textContent = `${formatBaht(r.claim_count)} บิล`;
        const td4 = document.createElement('td'); td4.style.cssText = 'font-weight:700;color:#059669;'; td4.textContent = `${formatBaht(r.total_credit)} ฿`;
        tr.append(td1, td2, td3, td4);
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      frag.append(tbl);
    }

    const h2 = document.createElement('strong');
    h2.style.cssText = 'font-size:13px;margin-top:6px;';
    h2.textContent = '📅 สรุปยอดแยกตามรอบกิจกรรม';
    frag.append(h2);

    const byWeek = data.byWeek || [];
    if (byWeek.length > 0) {
      const tbl2 = document.createElement('table');
      tbl2.className = 'soidao-recon-table';
      const thead2 = document.createElement('thead');
      const hr2 = document.createElement('tr');
      for (const col of ['รอบ', 'บิลทั้งหมด', 'เติมแล้ว', 'เครดิตที่เติมแล้ว', 'ค้างรอเติม']) {
        const th = document.createElement('th');
        th.textContent = col;
        hr2.append(th);
      }
      thead2.append(hr2);
      const tbody2 = document.createElement('tbody');
      for (const w of byWeek) {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td'); td1.style.fontWeight = '700'; td1.textContent = w.week_code || '-';
        const td2 = document.createElement('td'); td2.textContent = `${formatBaht(w.total_claims)}`;
        const td3 = document.createElement('td'); td3.textContent = `${formatBaht(w.paid_claims)}`;
        const td4 = document.createElement('td'); td4.style.cssText = 'font-weight:700;color:#059669;'; td4.textContent = `${formatBaht(w.paid_credit)} ฿`;
        const td5 = document.createElement('td'); td5.style.cssText = 'font-weight:700;color:#b45309;'; td5.textContent = `${formatBaht(w.unpaid_credit)} ฿`;
        tr.append(td1, td2, td3, td4, td5);
        tbody2.append(tr);
      }
      tbl2.append(thead2, tbody2);
      frag.append(tbl2);
    }

    els.soidaoReconContent.replaceChildren(frag);
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = `โหลดรายงานกระทบยอดไม่สำเร็จ: ${err.message}`;
    els.soidaoReconContent.replaceChildren(errDiv);
  }
}

function getYesterdayBangkokYmd() {
  const bkkMs = Date.now() + 7 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000;
  return new Date(bkkMs).toISOString().slice(0, 10);
}

function shiftSoidaoYmd(ymd, deltaDays) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function resolvePlayDateFromCsvFilename(fileName) {
  const name = String(fileName || '');
  // APPG/4KG export pattern: e.g. export-deposit-withdraw-APPG-22122026.csv (DDMMYYYY is download date -> play date is -1 day)
  const ddmmyyyy = name.match(/(?:^|[^0-9])(\d{2})(\d{2})(20\d{2})(?:[^0-9]|$)/);
  if (ddmmyyyy) {
    const dd = Number(ddmmyyyy[1]);
    const mm = Number(ddmmyyyy[2]);
    const yyyy = Number(ddmmyyyy[3]);
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      const downloadYmd = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      return { playDate: shiftSoidaoYmd(downloadYmd, -1), downloadYmd };
    }
  }
  const yyyymmdd = name.match(/(20\d{2})[-_]?(\d{2})[-_]?(\d{2})/);
  if (yyyymmdd) {
    const downloadYmd = `${yyyymmdd[1]}-${yyyymmdd[2]}-${yyyymmdd[3]}`;
    return { playDate: shiftSoidaoYmd(downloadYmd, -1), downloadYmd };
  }
  return null;
}

function detectCsvBrandMismatch(fileName, rawText) {
  const sites = getSoidaoSites();
  const active = getActiveSoidaoSite();
  if (!active || sites.length <= 1) return null;

  const upperName = String(fileName || '').toUpperCase();
  const sample = String(rawText || '').split(/\r?\n/).slice(0, 160).join('\n').toUpperCase();
  const scores = sites.map((s) => {
    let score = 0;
    let userHits = 0;
    const pfx = String(s.prefix || '').toUpperCase();
    if (pfx) {
      const userRe = new RegExp(`\\b${pfx}\\d{6,}`, 'g');
      const matches = sample.match(userRe) || [];
      userHits = matches.length;
      score += userHits * 10;
      if (upperName.includes(pfx)) score += 25;
    }
    for (const kw of s.matchShops || []) {
      const upKw = String(kw || '').toUpperCase();
      if (upKw.length >= 3 && upperName.includes(upKw)) score += 15;
    }
    return { site: s, score, userHits };
  }).sort((a, b) => b.score - a.score);

  const best = scores[0];
  const activeScore = scores.find((x) => x.site.id === active.id)?.score || 0;
  if (best && best.score >= 20 && best.site.id !== active.id && best.score > activeScore * 2) {
    return { detectedSite: best.site, userHits: best.userHits, activeSite: active };
  }
  return null;
}

function renderSoidaoImportBrandGuard() {
  if (!els.soidaoImportGuardBox) return;
  const rawText = els.soidaoImportRawText?.value || '';
  const fileName = state.soidaoImportFileName || '';
  const mismatch = detectCsvBrandMismatch(fileName, rawText);
  state.soidaoImportMismatch = mismatch;
  state.soidaoImportOverrideConfirmed = false;

  if (!mismatch) {
    els.soidaoImportGuardBox.classList.add('hidden');
    els.soidaoImportGuardBox.replaceChildren();
    return;
  }

  const box = document.createElement('div');
  box.className = 'soidao-import-guard-box';

  const title = document.createElement('div');
  title.style.fontWeight = '800';
  title.textContent = `🚨 ระวังอัปโหลดผิดเว็บ! ไฟล์นี้น่าจะเป็นของ "${mismatch.detectedSite.label}" ไม่ใช่ "${mismatch.activeSite.label}"`;

  const detail = document.createElement('div');
  detail.style.fontSize = '12.5px';
  detail.textContent = mismatch.userHits > 0
    ? `ระบบตรวจพบยูสเซอร์ขึ้นต้นด้วย "${mismatch.detectedSite.prefix}" จำนวน ${mismatch.userHits}+ รายการในตัวอย่างไฟล์นี้ กรุณาสลับไปเว็บที่ถูกต้องก่อนกดยืนยันนำเข้า`
    : `ชื่อไฟล์ตรงกับแบรนด์ "${mismatch.detectedSite.label}" แต่แท็บที่เลือกอยู่คือ "${mismatch.activeSite.label}"`;

  const actions = document.createElement('div');
  actions.className = 'soidao-action-row';

  const switchBtn = document.createElement('button');
  switchBtn.type = 'button';
  switchBtn.className = 'btn btn-primary compact';
  switchBtn.textContent = `🔄 สลับไปเว็บ ${mismatch.detectedSite.label} แล้วพรีวิวใหม่ทันที`;
  switchBtn.addEventListener('click', () => {
    switchSoidaoSite(mismatch.detectedSite.id);
    if ((els.soidaoImportRawText?.value || '').trim()) {
      previewSoidaoImport();
    }
  });

  const overrideLabel = document.createElement('label');
  overrideLabel.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;';
  const overrideCb = document.createElement('input');
  overrideCb.type = 'checkbox';
  overrideCb.addEventListener('change', () => {
    state.soidaoImportOverrideConfirmed = overrideCb.checked;
    const commitBtn = document.getElementById('soidaoImportCommitBtn');
    if (commitBtn && !commitBtn.dataset.noChanges) {
      commitBtn.disabled = !overrideCb.checked;
    }
  });
  overrideLabel.append(overrideCb, `ยืนยันว่าต้องการนำเข้าลง ${mismatch.activeSite.label} จริงๆ`);

  actions.append(switchBtn, overrideLabel);
  box.append(title, detail, actions);
  els.soidaoImportGuardBox.replaceChildren(box);
  els.soidaoImportGuardBox.classList.remove('hidden');
}

async function handleSoidaoCsvFileSelected(fileOrList, { append = false } = {}) {
  const filesArr = fileOrList instanceof File ? [fileOrList] : Array.from(fileOrList || []);
  if (filesArr.length === 0) return;
  try {
    const loaded = [];
    for (const file of filesArr) {
      const isXlsx = /\.xlsx$/i.test(file.name || '');
      if (isXlsx) {
        const dataUrl = await fileToDataUrl(file);
        const b64 = String(dataUrl || '').includes(',') ? String(dataUrl).split(',').pop() : String(dataUrl || '');
        loaded.push({ fileName: file.name || 'upload.xlsx', fileBase64: b64, rawText: '', isXlsx: true, size: file.size });
      } else {
        const text = await file.text();
        loaded.push({ fileName: file.name || 'upload.csv', fileBase64: '', rawText: text, isXlsx: false, size: file.size });
      }
    }

    const prevFiles = Array.isArray(state.soidaoImportFiles) ? state.soidaoImportFiles : [];
    // Smart pairing: if user already loaded 1 Apollo Gaming Excel file (e.g. รายการฝาก) and selects 1 more Excel file (e.g. ประวัติการถอนเงิน), auto-pair them!
    const isAutoPairAppend =
      !append &&
      loaded.length === 1 &&
      prevFiles.length === 1 &&
      loaded[0].isXlsx &&
      prevFiles[0].isXlsx &&
      loaded[0].fileName !== prevFiles[0].fileName &&
      state.soidaoImportNeedsSecondFile;

    let nextFiles;
    if (append || isAutoPairAppend) {
      nextFiles = [...prevFiles];
      for (const item of loaded) {
        const idx = nextFiles.findIndex((x) => x.fileName === item.fileName);
        if (idx >= 0) nextFiles[idx] = item;
        else nextFiles.push(item);
      }
    } else {
      nextFiles = loaded;
    }

    state.soidaoImportFiles = nextFiles;
    state.soidaoImportNeedsSecondFile = false;
    state.soidaoImportFileName = nextFiles.map((f) => f.fileName).join(' + ');
    state.soidaoImportFileBase64 = nextFiles.length === 1 && nextFiles[0].isXlsx ? nextFiles[0].fileBase64 : '';

    if (nextFiles.length === 1 && !nextFiles[0].isXlsx) {
      if (els.soidaoImportRawText) els.soidaoImportRawText.value = nextFiles[0].rawText;
    } else if (els.soidaoImportRawText) {
      els.soidaoImportRawText.value = '';
    }

    if (els.soidaoImportFileName) {
      const label = nextFiles.map((f) => `${f.isXlsx ? '📗' : '📄'} ${f.fileName} (${(f.size / 1024).toFixed(1)} KB)`).join('  +  ');
      els.soidaoImportFileName.textContent = `โหลดแล้ว ${nextFiles.length} ไฟล์: ${label}`;
    }

    let inferred = null;
    for (const f of nextFiles) {
      inferred = resolvePlayDateFromCsvFilename(f.fileName);
      if (inferred) break;
    }
    if (inferred && els.soidaoImportDateInput) {
      els.soidaoImportDateInput.value = inferred.playDate;
      if (els.soidaoImportDateHint) {
        els.soidaoImportDateHint.textContent = `📅 จับวันที่จากชื่อไฟล์ (${inferred.downloadYmd}) → รอบเล่นอัตโนมัติ: ${inferred.playDate} (-1 วัน)`;
      }
    }

    renderSoidaoImportBrandGuard();
    if (!state.soidaoImportMismatch) {
      await previewSoidaoImport({ autoDetectDate: !inferred });
    } else {
      els.soidaoImportPreviewBox?.classList.add('hidden');
      els.soidaoImportPreviewBox?.replaceChildren();
    }
  } catch (err) {
    showToast(`อ่านไฟล์ไม่สำเร็จ: ${err.message}`);
  }
}

async function previewSoidaoImport({ autoDetectDate = false } = {}) {
  if (!els.soidaoImportPreviewBox) return;
  const rawText = (els.soidaoImportRawText?.value || '').trim();
  const files = Array.isArray(state.soidaoImportFiles) ? state.soidaoImportFiles : [];
  const fileBase64 = state.soidaoImportFileBase64 || '';
  if (!rawText && !fileBase64 && files.length === 0) {
    showToast('กรุณาเลือกไฟล์ CSV/Excel (.xlsx) หรือวางข้อมูลยอดก่อนกดพรีวิว');
    return;
  }
  const cutoffDate = (els.soidaoImportDateInput?.value || getYesterdayBangkokYmd()).trim();
  const activeSite = getActiveSoidaoSite();
  renderSoidaoImportBrandGuard();

  els.soidaoImportPreviewBox.classList.remove('hidden');
  const loading = document.createElement('div');
  loading.style.cssText = 'padding:14px;text-align:center;color:#64748b;font-size:13px;';
  loading.textContent = `⏳ กำลังคำนวณพรีวิวบน ${activeSite?.label || 'เซิร์ฟเวอร์สอยดาว'}...`;
  els.soidaoImportPreviewBox.replaceChildren(loading);

  try {
    const reqBody = {
      siteId: activeSite?.id || '',
      cutoffDate,
      autoDetectDate: Boolean(autoDetectDate),
    };
    if (files.length > 0) {
      reqBody.files = files.map((f) => ({
        fileName: f.fileName,
        ...(f.fileBase64 ? { fileBase64: f.fileBase64 } : {}),
        ...(f.rawText ? { rawText: f.rawText } : {}),
      }));
    } else {
      reqBody.rawText = rawText;
      if (fileBase64) {
        reqBody.fileBase64 = fileBase64;
        reqBody.fileName = state.soidaoImportFileName || 'upload.xlsx';
      }
    }

    const data = await api('/api/soidao/imports/preview', {
      method: 'POST',
      body: JSON.stringify(reqBody),
    });

    const effectiveCutoff = data.cutoffDate || cutoffDate;
    if (data.dateAutoAdopted && data.detectedDate && els.soidaoImportDateInput) {
      els.soidaoImportDateInput.value = data.detectedDate;
      if (els.soidaoImportDateHint) {
        els.soidaoImportDateHint.textContent = `📅 อ่านวันที่จริงจากคอลัมน์ "วันที่" ในไฟล์อัตโนมัติ: ${data.detectedDate}`;
      }
    }

    state.soidaoImportNeedsSecondFile = false;
    state.soidaoImportPreview = {
      data,
      cutoffDate: effectiveCutoff,
      rawText,
      fileBase64,
      files: reqBody.files || null,
      fileName: state.soidaoImportFileName || '',
      site: data.site || activeSite,
    };
    renderSoidaoImportPreviewResult(data, effectiveCutoff, data.site || activeSite);
  } catch (err) {
    const msg = String(err.message || '');
    const needsPair = msg.includes('คู่กัน 2 ไฟล์') || msg.includes('ประวัติการถอนเงิน') || msg.includes('รายการฝาก');
    state.soidaoImportNeedsSecondFile = needsPair;
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = needsPair ? msg : `พรีวิวไม่สำเร็จ: ${msg}`;
    if (needsPair) {
      const hintBtn = document.createElement('button');
      hintBtn.type = 'button';
      hintBtn.className = 'btn btn-primary compact';
      hintBtn.style.marginTop = '8px';
      hintBtn.textContent = '➕ คลิกเพื่อเลือกไฟล์คู่ที่ขาด (ระบบจะจับคู่ให้ทันที)';
      hintBtn.addEventListener('click', () => els.soidaoImportFileInput?.click());
      const wrap = document.createElement('div');
      wrap.append(errDiv, hintBtn);
      els.soidaoImportPreviewBox.replaceChildren(wrap);
      return;
    }
    els.soidaoImportPreviewBox.replaceChildren(errDiv);
  }
}

function renderSoidaoImportPreviewResult(data, cutoffDate, site) {
  if (!els.soidaoImportPreviewBox) return;
  const card = document.createElement('div');
  card.className = 'soidao-import-preview-card';

  const isTopup = Boolean(data.topupAvailable && data.topupPreview);
  const tp = data.topupPreview || {};
  const pv = data.preview || {};
  const dupContent = data.duplicateContentBatch || null;
  const ps = data.pairedSummary || null;

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
  const title = document.createElement('strong');
  title.style.fontSize = '14px';
  title.textContent = isTopup
    ? `⚡ โหมดเติมส่วนต่าง (Top-up Diff) — ${site?.label || ''} · วันที่ ${cutoffDate}`
    : `📊 พรีวิวนำเข้าปกติ — ${site?.label || ''} · วันที่ ${cutoffDate}`;
  head.append(title);
  card.append(head);

  if (dupContent) {
    const dupBox = document.createElement('div');
    dupBox.className = 'soidao-alert-box danger';
    dupBox.textContent = `⛔ กันนำเข้าข้อมูลซ้ำ (SHA-256): ${dupContent.warning}`;
    card.append(dupBox);
  }

  if (data.dateSelectionMismatchWarning) {
    const dmBox = document.createElement('div');
    dmBox.className = 'soidao-alert-box danger';
    dmBox.textContent = data.dateSelectionMismatchWarning;
    card.append(dmBox);
  }

  if (ps) {
    const pairBox = document.createElement('div');
    pairBox.className = 'soidao-alert-box info';
    pairBox.textContent = `🔗 รวมไฟล์คู่ Apollo Gaming สำเร็จ (วันที่ในไฟล์: ${ps.detectedDate || cutoffDate}) · ฝากสำเร็จ ${formatBaht(ps.depositBillCount)} บิล (${formatBaht(Math.round(ps.depositTotal))} ฿) · ถอนสำเร็จ ${formatBaht(ps.withdrawBillCount)} บิล (${formatBaht(Math.round(ps.withdrawTotal))} ฿) · ตัด Cashback/วงล้อออก ${formatBaht(ps.excludedNonDepositCount)} รายการ`;
    card.append(pairBox);
  }

  if (data.duplicateDateWarning) {
    const warn = document.createElement('div');
    warn.className = 'soidao-alert-box info';
    warn.textContent = `ℹ️ ${data.duplicateDateWarning} — ระบบเปลี่ยนเป็นโหมด "เติมเฉพาะส่วนต่าง" ให้อัตโนมัติ (ไม่หักดาวเดิม/ไม่แจกซ้ำคนเดิม)`;
    card.append(warn);
  }

  const kpis = document.createElement('div');
  kpis.className = 'soidao-import-kpis';
  const basisTotal = pv.calcMode === 'NET_LOSS' ? (pv.totalNetLossPositive ?? pv.totalDeposit ?? 0) : (pv.totalDeposit ?? 0);
  const kpiItems = isTopup
    ? [
        { label: 'สมาชิกในไฟล์', val: `${formatBaht(tp.uniqueMembersInFile)} คน` },
        { label: 'สมาชิกใหม่ตกหล่น', val: `+${formatBaht(tp.newMemberCount)} คน (+${formatBaht(tp.newStarsTotal)} ดาว)` },
        { label: 'ยอดเพิ่มจากเดิม', val: `+${formatBaht(tp.increasedCount)} คน (+${formatBaht(tp.increasedStarsTotal)} ดาว)` },
        { label: 'รวมดาวที่จะเติมเพิ่ม', val: `+${formatBaht(tp.totalDeltaStars)} ดาว` },
      ]
    : [
        { label: 'สมาชิกในไฟล์', val: `${formatBaht(pv.uniqueMembers)} คน` },
        { label: 'สมาชิกมีสิทธิ์ได้ดาว', val: `${formatBaht(pv.eligibleCount)} คน` },
        { label: 'ยอดเสีย/ยอดรวมที่คำนวณ', val: `${formatBaht(Math.round(basisTotal))} ฿` },
        { label: 'ดาวที่จะแจกทั้งหมด', val: `${formatBaht(pv.totalStars)} ดาว` },
      ];
  for (const k of kpiItems) {
    const box = document.createElement('div');
    box.className = 'soidao-import-kpi';
    const sp = document.createElement('span');
    sp.textContent = k.label;
    const st = document.createElement('strong');
    st.textContent = k.val;
    box.append(sp, st);
    kpis.append(box);
  }
  card.append(kpis);

  const sampleRows = isTopup ? (tp.changedItems || []).slice(0, 10) : (pv.items || []).filter((x) => x.earnedStars > 0).slice(0, 10);
  if (sampleRows.length > 0) {
    const tbl = document.createElement('table');
    tbl.className = 'soidao-recon-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const col of ['ยูสเซอร์', 'เบอร์/คีย์', 'ยอดคำนวณ', isTopup ? 'ดาวเติมเพิ่ม' : 'ดาวที่จะได้']) {
      const th = document.createElement('th');
      th.textContent = col;
      hr.append(th);
    }
    thead.append(hr);
    const tbody = document.createElement('tbody');
    for (const r of sampleRows) {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td'); td1.style.fontWeight = '700'; td1.textContent = r.name || r.username || '-';
      const td2 = document.createElement('td'); td2.textContent = r.phone || '-';
      const td3 = document.createElement('td'); td3.textContent = `${formatBaht(Math.round(isTopup ? (r.deltaBasis ?? r.newBasis ?? 0) : (r.basisAmount ?? r.netLoss ?? r.deposit ?? 0)))} ฿`;
      const td4 = document.createElement('td'); td4.style.cssText = 'font-weight:700;color:#059669;'; td4.textContent = `+${formatBaht(isTopup ? (r.deltaStars ?? 0) : (r.earnedStars ?? 0))} ดาว`;
      tr.append(td1, td2, td3, td4);
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    card.append(tbl);
  }

  const noChanges = isTopup && !tp.hasAnyChanges;
  if (dupContent) {
    // Blocked by SHA-256 duplicate-content guard: do not render Commit button
  } else if (noChanges) {
    const okBox = document.createElement('div');
    okBox.className = 'soidao-alert-box success';
    okBox.textContent = '✅ ข้อมูลในไฟล์นี้ครบถ้วน 100% แล้ว ไม่มีรายการตกหล่นหรือดาวส่วนต่างที่ต้องเติมเพิ่ม';
    card.append(okBox);
  } else {
    const commitRow = document.createElement('div');
    commitRow.className = 'soidao-action-row';
    const commitBtn = document.createElement('button');
    commitBtn.type = 'button';
    commitBtn.id = 'soidaoImportCommitBtn';
    commitBtn.className = 'btn btn-approve';
    const starsLabel = isTopup ? `+${formatBaht(tp.totalDeltaStars)} ดาว (เติมส่วนต่าง)` : `${formatBaht(pv.totalStars)} ดาว`;
    commitBtn.textContent = `✅ ยืนยันนำเข้าแจก ${starsLabel} ให้ ${site?.label || 'เว็บนี้'}`;
    if (state.soidaoImportMismatch && !state.soidaoImportOverrideConfirmed) {
      commitBtn.disabled = true;
    }
    commitBtn.addEventListener('click', () => commitSoidaoImport(isTopup ? 'TOPUP' : 'NORMAL', commitBtn));
    commitRow.append(commitBtn);
    card.append(commitRow);
  }

  els.soidaoImportPreviewBox.replaceChildren(card);
}

async function commitSoidaoImport(mode, btnEl) {
  const ctx = state.soidaoImportPreview;
  if (!ctx) return;
  if (state.soidaoImportMismatch && !state.soidaoImportOverrideConfirmed) {
    showToast('กรุณาสลับไปเว็บที่ตรงกับไฟล์ก่อนยืนยันนำเข้าครับ');
    return;
  }
  const siteLabel = ctx.site?.label || 'เว็บนี้';
  const ok = window.confirm(`ยืนยันนำเข้ายอดรอบวันที่ ${ctx.cutoffDate} ลง "${siteLabel}" (${mode === 'TOPUP' ? 'โหมดเติมส่วนต่าง' : 'โหมดนำเข้าปกติ'}) ใช่หรือไม่?`);
  if (!ok) return;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ กำลังนำเข้าและแจกดาว...';
  }

  try {
    const res = await api('/api/soidao/imports/commit', {
      method: 'POST',
      body: JSON.stringify({
        siteId: ctx.site?.id || '',
        cutoffDate: ctx.cutoffDate,
        rawText: ctx.rawText,
        ...(Array.isArray(ctx.files) && ctx.files.length > 0 ? { files: ctx.files } : {}),
        ...(ctx.fileBase64 ? { fileBase64: ctx.fileBase64 } : {}),
        note: (els.soidaoImportNoteInput?.value || '').trim(),
        mode,
        fileName: ctx.fileName || state.soidaoImportFileName || '',
      }),
    });
    const starsIssued = Number(res.summary?.totalStarsIssued ?? res.summary?.totalDeltaStars ?? res.batch?.total_stars_issued ?? 0);
    showToast(`✅ นำเข้ายอดให้ ${siteLabel} สำเร็จ! แจกเพิ่ม ${formatBaht(starsIssued)} ดาว`);
    state.soidaoImportPreview = null;
    state.soidaoImportFiles = [];
    state.soidaoImportFileBase64 = '';
    if (els.soidaoImportPreviewBox) {
      const doneBox = document.createElement('div');
      doneBox.className = 'soidao-alert-box success';
      doneBox.textContent = `✅ นำเข้ายอดรอบวันที่ ${ctx.cutoffDate} ลง "${siteLabel}" เรียบร้อยแล้ว! แจกดาวเพิ่มทั้งหมด ${formatBaht(starsIssued)} ดาว`;
      els.soidaoImportPreviewBox.replaceChildren(doneBox);
    }
    await Promise.all([loadSoidaoSummary(), loadSoidaoImportHistory()]);
  } catch (err) {
    showToast(`นำเข้าไม่สำเร็จ: ${err.message}`);
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = '✅ ลองยืนยันนำเข้าอีกครั้ง';
    }
  }
}

async function loadSoidaoImportHistory() {
  if (!els.soidaoImportHistoryWrap || !state.soidaoCanImport) return;
  const activeSite = getActiveSoidaoSite();
  const loading = document.createElement('div');
  loading.style.cssText = 'padding:14px;text-align:center;color:#64748b;font-size:12.5px;';
  loading.textContent = `กำลังโหลดประวัตินำเข้า (${activeSite?.label || ''})...`;
  els.soidaoImportHistoryWrap.replaceChildren(loading);

  try {
    const siteQs = soidaoSiteQueryParam();
    const data = await api(`/api/soidao/imports${siteQs ? `?${siteQs}` : ''}`);
    const batches = (data.batches || []).slice(0, 12);
    if (batches.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:14px;text-align:center;color:#64748b;font-size:12.5px;';
      empty.textContent = 'ยังไม่มีประวัตินำเข้าไฟล์ในเว็บนี้';
      els.soidaoImportHistoryWrap.replaceChildren(empty);
      return;
    }

    const tbl = document.createElement('table');
    tbl.className = 'soidao-recon-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const col of ['รอบวันที่', 'รอบ', 'มีสิทธิ์', 'ยอดนำเข้า', 'ดาวที่แจก', 'ผู้นำเข้า', 'เวลา']) {
      const th = document.createElement('th');
      th.textContent = col;
      hr.append(th);
    }
    thead.append(hr);
    const tbody = document.createElement('tbody');
    for (const b of batches) {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td'); td1.style.fontWeight = '700'; td1.textContent = b.cutoffDate || '-';
      const td2 = document.createElement('td'); td2.textContent = b.weekCode || '-';
      const td3 = document.createElement('td'); td3.textContent = `${formatBaht(b.eligibleMembers)} คน`;
      const td4 = document.createElement('td'); td4.textContent = `${formatBaht(Math.round(b.totalDeposit || 0))} ฿`;
      const td5 = document.createElement('td'); td5.style.cssText = 'font-weight:700;color:#059669;'; td5.textContent = `${formatBaht(b.totalStarsIssued)} ดาว`;
      const td6 = document.createElement('td'); td6.textContent = b.importedBy || '-';
      const td7 = document.createElement('td'); td7.style.fontSize = '11.5px'; td7.textContent = b.createdAt || '-';
      tr.append(td1, td2, td3, td4, td5, td6, td7);
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    els.soidaoImportHistoryWrap.replaceChildren(tbl);
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = `โหลดประวัตินำเข้าไม่สำเร็จ: ${err.message}`;
    els.soidaoImportHistoryWrap.replaceChildren(errDiv);
  }
}

function updateBulkSelectBarUI() {
  const on = Boolean(state.bulkSelectMode);
  els.toggleBulkSelectBtn?.classList.toggle('active', on);
  els.bulkSelectBar?.classList.toggle('hidden', !on);
  if (!on) return;

  const visibleIds = (state.conversations || []).map((c) => c.id);
  const visibleSet = new Set(visibleIds);
  // Prune any selected IDs no longer in the current filtered list
  for (const id of Array.from(state.bulkSelectedIds)) {
    if (!visibleSet.has(id)) state.bulkSelectedIds.delete(id);
  }
  const selectedCount = state.bulkSelectedIds.size;
  const allSelected = visibleIds.length > 0 && selectedCount === visibleIds.length;
  if (els.bulkSelectAllBtn) {
    els.bulkSelectAllBtn.textContent = allSelected
      ? `ยกเลิกทั้งหมด (${visibleIds.length})`
      : `เลือกทั้งหมด (${visibleIds.length})`;
  }
  const isRepliedBox = state.filter?.box === 'replied';
  if (els.bulkMarkRepliedBtn) {
    els.bulkMarkRepliedBtn.disabled = selectedCount === 0;
    els.bulkMarkRepliedBtn.textContent = isRepliedBox
      ? `↩ ย้ายกลับรอตอบ (${selectedCount})`
      : `✓ ไม่ต้องตอบ (${selectedCount})`;
  }
}

function exitBulkSelectMode() {
  state.bulkSelectMode = false;
  state.bulkSelectedIds.clear();
  state.bulkLastClickedIdx = -1;
  updateBulkSelectBarUI();
  renderConversations();
}

function closeInfoDrawer() {
  els.infoPanel?.classList.remove('drawer-open');
  els.infoPanelBackdrop?.classList.add('hidden');
  els.toggleInfoPanelBtn?.classList.remove('active');
}

function toggleInfoPanel() {
  if (!state.activeConversation || !els.infoPanel) return;
  const isNarrow = window.innerWidth <= 1120;
  if (isNarrow) {
    const willOpen = !els.infoPanel.classList.contains('drawer-open');
    els.infoPanel.classList.toggle('drawer-open', willOpen);
    els.infoPanelBackdrop?.classList.toggle('hidden', !willOpen);
    els.toggleInfoPanelBtn?.classList.toggle('active', willOpen);
    if (willOpen) {
      els.customerNotesInput?.focus();
    }
  } else {
    const shell = document.getElementById('appShell');
    if (shell) {
      const collapsed = shell.classList.toggle('info-collapsed');
      els.toggleInfoPanelBtn?.classList.toggle('active', !collapsed);
    }
  }
}

// -----------------------------------------------------------------------------
// 12. Slip Verification Queue & BOT MiniQR Duplicate Detection
// -----------------------------------------------------------------------------
function renderSlipQueueBadge() {
  const count = Number(state.pendingSlipChecks || 0);
  if (els.slipQueueBadge) updateBadge(els.slipQueueBadge, count);
  if (els.miniSlipQueueDot) {
    els.miniSlipQueueDot.textContent = count > 99 ? '99+' : String(count);
    els.miniSlipQueueDot.classList.toggle('hidden', count <= 0);
  }
  if (els.slipQueueCountPill) {
    els.slipQueueCountPill.textContent = `รอตรวจ ${count}`;
  }
}

async function openSubmitSlipDialog(imageUrl) {
  if (!els.submitSlipDialog || !imageUrl) return;
  const conv = state.activeConversation;
  state.submitSlipContext = {
    imageUrl,
    qrRaw: '',
    conversationId: conv?.id || null,
    channelId: conv?.channel_id || null,
    customerId: conv?.customer_id || null,
    customerName: conv?.customer_name || '',
    shopLabel: conv ? `${conv.platform === 'facebook' ? 'FB' : 'LINE'} ${conv.shop_code || ''} · ${conv.channel_name || ''}` : '',
  };

  if (els.submitSlipThumb) els.submitSlipThumb.src = imageUrl;
  if (els.submitSlipPeerInfo) {
    els.submitSlipPeerInfo.textContent = conv
      ? `${conv.customer_name || 'ลูกค้า'} (${state.submitSlipContext.shopLabel})`
      : 'สลิปโอนเงิน';
  }
  if (els.submitSlipAmountInput) els.submitSlipAmountInput.value = '';
  if (els.submitSlipUsernameInput) els.submitSlipUsernameInput.value = conv?.customer_username || '';
  if (els.submitSlipNoteInput) els.submitSlipNoteInput.value = '';

  if (els.submitSlipPrecheckBox) {
    els.submitSlipPrecheckBox.className = 'slip-precheck-box';
    els.submitSlipPrecheckBox.textContent = '⏳ กำลังสแกน QR สลิปไทย & ตรวจสอบสลิปซ้ำข้ามร้าน...';
  }

  if (els.lightboxDialog?.open) els.lightboxDialog.close();
  if (!els.submitSlipDialog.open) els.submitSlipDialog.showModal();

  // Auto-scan QR on-device + run server precheck (BOT MiniQR + SHA-256 duplicate check)
  try {
    const scan = await scanQrFromImageUrl(imageUrl);
    if (state.submitSlipContext?.imageUrl !== imageUrl) return;
    state.submitSlipContext.qrRaw = scan.qrRaw || '';

    const pre = await api('/api/slip-checks/precheck', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, qrRaw: scan.qrRaw || '' }),
    });
    if (state.submitSlipContext?.imageUrl !== imageUrl) return;

    const lines = [];
    if (pre.qrInfo?.valid) {
      lines.push(`🏦 พบ QR สลิปไทย: ${pre.qrInfo.bankName} (รหัส ${pre.qrInfo.bankCode})`);
      lines.push(`🔑 เลขอ้างอิง (TransRef): ${pre.qrInfo.transRef}`);
    } else if (!scan.supported) {
      lines.push('ℹ️ เบราว์เซอร์นี้ไม่รองรับสแกน QR อัตโนมัติ (ระบบยังเช็คไฟล์ภาพซ้ำและส่งให้หัวหน้าตรวจได้ตามปกติ)');
    } else {
      lines.push('ℹ️ ไม่พบ QR Code บนรูปภาพนี้ (ยังส่งให้หัวหน้าเช็ค Statement ได้ตามปกติ)');
    }

    if (pre.duplicate) {
      els.submitSlipPrecheckBox.className = 'slip-precheck-box danger';
      lines.unshift(pre.duplicate.message);
    } else {
      els.submitSlipPrecheckBox.className = pre.qrInfo?.valid ? 'slip-precheck-box ok' : 'slip-precheck-box';
      lines.push('✅ ยังไม่พบประวัติสลิปซ้ำในระบบ');
    }

    els.submitSlipPrecheckBox.replaceChildren();
    lines.forEach((txt, i) => {
      const div = document.createElement('div');
      if (i === 0 && pre.duplicate) div.style.fontWeight = '800';
      div.textContent = txt;
      els.submitSlipPrecheckBox.append(div);
    });
  } catch {
    if (els.submitSlipPrecheckBox) {
      els.submitSlipPrecheckBox.className = 'slip-precheck-box';
      els.submitSlipPrecheckBox.textContent = 'ℹ️ พร้อมส่งสลิปให้หัวหน้าตรวจสอบ';
    }
  }
}

async function openSlipQueueDialog(initialStatus = null) {
  if (!els.slipQueueDialog) return;
  if (initialStatus) {
    state.slipQueueStatus = initialStatus;
    document.querySelectorAll('#slipQueueFilterPills .team-filter-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.slipStatus === state.slipQueueStatus);
    });
  }
  if (!els.slipQueueDialog.open) {
    els.slipQueueDialog.showModal();
  }
  await loadSlipQueue();
}

async function loadSlipQueue() {
  if (!els.slipQueueList) return;
  const loading = document.createElement('div');
  loading.style.cssText = 'padding:20px;text-align:center;color:#64748b;font-size:13px;';
  loading.textContent = 'กำลังโหลดคิวตรวจสลิป...';
  els.slipQueueList.replaceChildren(loading);

  try {
    const qs = new URLSearchParams({
      status: state.slipQueueStatus || 'pending',
      q: state.slipQueueSearch || '',
    });
    const data = await api(`/api/slip-checks?${qs.toString()}`);
    state.pendingSlipChecks = Number(data.pendingCount || 0);
    renderSlipQueueBadge();

    const slips = data.slips || [];
    const canReview = Boolean(data.canReview);

    if (slips.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:28px;text-align:center;color:#64748b;font-size:13px;';
      empty.textContent = state.slipQueueStatus === 'pending'
        ? 'ไม่มีสลิปรอตรวจในขณะนี้ 🎉'
        : 'ไม่พบรายการสลิปในหมวดนี้';
      els.slipQueueList.replaceChildren(empty);
      return;
    }

    const statusBadgeMap = {
      pending: { cls: 'PENDING', label: '⏳ รอหัวหน้าตรวจ' },
      approved: { cls: 'PAID', label: '✅ ยอดเข้าจริง' },
      rejected: { cls: 'MERGED', label: '❌ ไม่พบยอด / ปลอม' },
    };

    const cards = slips.map((s) => {
      const card = document.createElement('div');
      card.className = `slip-card status-${s.status || 'pending'}${s.duplicate_of_id ? ' is-duplicate' : ''}`;

      // Thumbnail
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'slip-thumb-btn';
      thumbBtn.title = 'คลิกดูสลิปขนาดใหญ่ / ซูม / หมุน / บันทึก';
      const thumbImg = document.createElement('img');
      thumbImg.src = s.image_url;
      thumbImg.alt = 'รูปสลิป';
      thumbImg.loading = 'lazy';
      thumbBtn.append(thumbImg);
      thumbBtn.addEventListener('click', () => openLightbox(s.image_url, { allowSubmitSlip: false }));

      // Body
      const body = document.createElement('div');
      body.className = 'slip-card-body';

      const head = document.createElement('div');
      head.className = 'slip-card-head';

      const titleSide = document.createElement('div');
      titleSide.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
      const stInfo = statusBadgeMap[s.status] || statusBadgeMap.pending;
      const stPill = document.createElement('span');
      stPill.className = `soidao-status-badge ${stInfo.cls}`;
      stPill.textContent = stInfo.label;
      titleSide.append(stPill);

      if (s.channel_shop_code) {
        const chPill = document.createElement('span');
        chPill.className = `channel-pill ${s.channel_platform || 'line'}`;
        chPill.textContent = `${s.channel_platform === 'facebook' ? 'FB' : 'LINE'} ${s.channel_shop_code}`;
        const slipColor = getChannelThemeColor(s.channel_id, s.channel_theme_color);
        if (slipColor) applyShopPillTheme(chPill, slipColor);
        titleSide.append(chPill);
      }

      const custName = document.createElement('strong');
      custName.style.fontSize = '13.5px';
      custName.textContent = s.customer_name || 'ลูกค้า';
      titleSide.append(custName);

      if (s.customer_username) {
        const uSpan = document.createElement('span');
        uSpan.className = 'agent-chip';
        uSpan.textContent = `👤 ${s.customer_username}`;
        titleSide.append(uSpan);
      }

      const amtSide = document.createElement('strong');
      amtSide.style.cssText = 'font-size:16px;color:#059669;white-space:nowrap;';
      amtSide.textContent = s.claimed_amount !== null && s.claimed_amount !== undefined
        ? `${formatBaht(s.claimed_amount)} ฿`
        : 'ไม่ระบุยอด';

      head.append(titleSide, amtSide);
      body.append(head);

      // Duplicate anti-fraud alert
      if (s.duplicate_of_id || s.duplicate_reason) {
        const dupBox = document.createElement('div');
        dupBox.className = 'soidao-alert-box danger';
        dupBox.style.padding = '7px 10px';
        dupBox.textContent = `🚨 ตรวจพบสลิปซ้ำ: ${s.duplicate_reason || 'เคยมีการส่งสลิปนี้แล้วในระบบ!'}`;
        body.append(dupBox);
      }

      // QR info pill
      if (s.trans_ref) {
        const qrPill = document.createElement('div');
        qrPill.className = 'slip-qr-pill';
        qrPill.textContent = `🏦 ${s.bank_name || `ธนาคาร ${s.bank_code}`} · Ref: ${s.trans_ref}`;
        body.append(qrPill);
      }

      if (s.admin_note) {
        const noteEl = document.createElement('div');
        noteEl.style.cssText = 'font-size:12.5px;color:#334155;';
        noteEl.textContent = `💬 โน้ตแอดมิน: ${s.admin_note}`;
        body.append(noteEl);
      }

      const meta = document.createElement('div');
      meta.className = 'team-card-meta';
      meta.textContent = `ส่งตรวจโดย ${s.submitted_by_name || 'แอดมิน'} · ${formatTime(s.created_at)}`;
      body.append(meta);

      if (s.status !== 'pending' && s.reviewed_by_name) {
        const revBox = document.createElement('div');
        revBox.className = `soidao-alert-box ${s.status === 'approved' ? 'success' : 'danger'}`;
        revBox.style.padding = '7px 10px';
        revBox.textContent = `${s.status === 'approved' ? '✅ ยืนยันยอดเข้าโดย' : '❌ ปฏิเสธโดย'} ${s.reviewed_by_name}${s.reviewed_at ? ` (${formatTime(s.reviewed_at)})` : ''}${s.review_note ? ` · ${s.review_note}` : ''}`;
        body.append(revBox);
      }

      // Quick utility buttons
      const utilRow = document.createElement('div');
      utilRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;';

      if (s.conversation_id) {
        const chatBtn = document.createElement('button');
        chatBtn.type = 'button';
        chatBtn.className = 'btn btn-secondary compact';
        chatBtn.textContent = '💬 เปิดแชทลูกค้า';
        chatBtn.addEventListener('click', async () => {
          els.slipQueueDialog?.close();
          await selectConversation(s.conversation_id);
        });
        utilRow.append(chatBtn);
      }

      const cpBtn = document.createElement('button');
      cpBtn.type = 'button';
      cpBtn.className = 'btn btn-secondary compact';
      cpBtn.textContent = '📋 คัดลอกรูป';
      cpBtn.addEventListener('click', () => copyChatImageToClipboard(s.image_url));

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'btn btn-secondary compact';
      dlBtn.textContent = '⬇️ บันทึกรูป';
      dlBtn.addEventListener('click', () => downloadChatImage(s.image_url, `slip_${s.id}.png`));

      utilRow.append(cpBtn, dlBtn);
      body.append(utilRow);

      // Supervisor review controls
      if (canReview) {
        const revBar = document.createElement('div');
        revBar.className = 'slip-review-bar';

        if (s.status === 'pending') {
          const revNoteInput = document.createElement('input');
          revNoteInput.type = 'text';
          revNoteInput.className = 'text-input compact slip-review-note-input';
          revNoteInput.placeholder = 'บันทึกผลตรวจ Statement (ไม่บังคับ เช่น เข้ากสิกร 22:10 ตรง)';

          const approveBtn = document.createElement('button');
          approveBtn.type = 'button';
          approveBtn.className = 'btn btn-approve compact';
          approveBtn.textContent = '✅ ยอดเข้าจริง';
          approveBtn.addEventListener('click', async () => {
            approveBtn.disabled = true;
            try {
              await api(`/api/slip-checks/${s.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: 'approved', reviewNote: revNoteInput.value.trim() }),
              });
              showToast('✅ ยืนยันยอดเข้าจริงแล้ว แจ้งเตือนกลับแอดมินทันที!');
              await loadSlipQueue();
            } catch (err) {
              showToast(`ทำรายการไม่สำเร็จ: ${err.message}`);
              approveBtn.disabled = false;
            }
          });

          const rejectBtn = document.createElement('button');
          rejectBtn.type = 'button';
          rejectBtn.className = 'btn btn-danger compact';
          rejectBtn.textContent = '❌ ไม่พบยอด / ปลอม';
          rejectBtn.addEventListener('click', async () => {
            rejectBtn.disabled = true;
            try {
              await api(`/api/slip-checks/${s.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: 'rejected', reviewNote: revNoteInput.value.trim() || 'ไม่พบยอดใน Statement' }),
              });
              showToast('❌ บันทึกปฏิเสธสลิปแล้ว แจ้งเตือนกลับแอดมินทันที');
              await loadSlipQueue();
            } catch (err) {
              showToast(`ทำรายการไม่สำเร็จ: ${err.message}`);
              rejectBtn.disabled = false;
            }
          });

          revBar.append(revNoteInput, approveBtn, rejectBtn);
        } else {
          const reopenBtn = document.createElement('button');
          reopenBtn.type = 'button';
          reopenBtn.className = 'btn btn-secondary compact';
          reopenBtn.textContent = '↺ ย้อนกลับเป็นรอตรวจ';
          reopenBtn.addEventListener('click', async () => {
            try {
              await api(`/api/slip-checks/${s.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: 'pending', reviewNote: '' }),
              });
              await loadSlipQueue();
            } catch (err) {
              showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
            }
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-danger compact';
          delBtn.textContent = 'ลบ';
          delBtn.addEventListener('click', async () => {
            if (!window.confirm('ลบรายการตรวจสลิปนี้ออกจากคิวใช่หรือไม่?')) return;
            try {
              await api(`/api/slip-checks/${s.id}`, { method: 'DELETE' });
              await loadSlipQueue();
            } catch (err) {
              showToast(`ลบไม่สำเร็จ: ${err.message}`);
            }
          });

          revBar.append(reopenBtn, delBtn);
        }

        body.append(revBar);
      }

      card.append(thumbBtn, body);
      return card;
    });

    els.slipQueueList.replaceChildren(...cards);
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'soidao-alert-box danger';
    errDiv.textContent = `โหลดคิวตรวจสลิปไม่สำเร็จ: ${err.message}`;
    els.slipQueueList.replaceChildren(errDiv);
  }
}

// -----------------------------------------------------------------------------
// Event Bindings
// -----------------------------------------------------------------------------
function bindEvents() {
  // Sidebar collapse toggle (persisted in localStorage)
  const applySidebarCollapsed = (collapsed) => {
    els.appShell.classList.toggle('sidebar-collapsed', collapsed);
    document.body.classList.toggle('sidebar-is-collapsed', collapsed);
    if (els.sidebarToggleBtn) {
      els.sidebarToggleBtn.title = collapsed ? 'กางแถบเมนูซ้าย' : 'ยุบแถบเมนูซ้าย';
      els.sidebarToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  };
  applySidebarCollapsed(localStorage.getItem('dmcare_sidebar_collapsed') === '1');

  if (els.sidebarToggleBtn) {
    els.sidebarToggleBtn.addEventListener('click', () => {
      const next = !els.appShell.classList.contains('sidebar-collapsed');
      localStorage.setItem('dmcare_sidebar_collapsed', next ? '1' : '0');
      applySidebarCollapsed(next);
    });
  }
  if (els.sidebarBrand) {
    els.sidebarBrand.addEventListener('click', () => {
      if (els.appShell.classList.contains('sidebar-collapsed')) {
        localStorage.setItem('dmcare_sidebar_collapsed', '0');
        applySidebarCollapsed(false);
      }
    });
  }
  if (els.userAvatarBadge) {
    els.userAvatarBadge.parentElement?.addEventListener('click', () => {
      if (els.appShell.classList.contains('sidebar-collapsed')) {
        localStorage.setItem('dmcare_sidebar_collapsed', '0');
        applySidebarCollapsed(false);
      }
    });
  }

  // Platform & Settings dropdown accordions (LINE OA, Facebook Pages, Shop Settings)
  const setupPlatformDropdown = (btn, listEl, storageKey, defaultOpen = true) => {
    if (!btn || !listEl) return;
    const applyState = (expanded) => {
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      listEl.classList.toggle('collapsed', !expanded);
    };
    const saved = localStorage.getItem(storageKey);
    const initialExpanded = saved === null ? defaultOpen : saved === '1';
    applyState(initialExpanded);
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('aria-expanded') !== 'true';
      localStorage.setItem(storageKey, next ? '1' : '0');
      applyState(next);
    });
  };
  setupPlatformDropdown(els.toggleLineGroupBtn, els.lineGroupBody || els.lineChannelList, 'dmcare_nav_group_line', true);
  setupPlatformDropdown(els.toggleFbGroupBtn, els.fbGroupBody || els.fbChannelList, 'dmcare_nav_group_facebook', true);
  setupPlatformDropdown(els.toggleSettingsGroupBtn, els.settingsGroupBody, 'dmcare_nav_group_settings', false);

  // Collapsible AI Evidence panel (collapsed by default so Customer Info & Notes stay on top)
  const toggleAiPanelBtn = document.getElementById('toggleAiPanelBtn');
  const aiVerifyBody = document.getElementById('aiVerifyBody');
  if (toggleAiPanelBtn && aiVerifyBody) {
    const applyAiPanelState = (expanded) => {
      toggleAiPanelBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      aiVerifyBody.classList.toggle('collapsed', !expanded);
    };
    applyAiPanelState(localStorage.getItem('dmcare_ai_panel_open') === '1');
    toggleAiPanelBtn.addEventListener('click', () => {
      const next = toggleAiPanelBtn.getAttribute('aria-expanded') !== 'true';
      localStorage.setItem('dmcare_ai_panel_open', next ? '1' : '0');
      applyAiPanelState(next);
    });
  }

  // Mini-rail quick action delegates (when sidebar is collapsed)
  document.querySelectorAll('.mini-rail-btn[data-filter-platform]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      closeAllWorkspacePages({ skipSync: true });
      state.filter.platform = btn.dataset.filterPlatform;
      state.filter.channelId = 'all';
      syncTopNavActive();
      renderChannels();
      await loadConversations();
    });
  });
  if (els.miniTeamBoardBtn) els.miniTeamBoardBtn.addEventListener('click', () => openTeamBoard());
  if (els.miniCrmBtn) els.miniCrmBtn.addEventListener('click', () => openCrmDirectory());
  if (els.miniAuditLogBtn) els.miniAuditLogBtn.addEventListener('click', () => openAuditLogViewer());
  if (els.miniDashboardBtn) els.miniDashboardBtn.addEventListener('click', () => els.openDashboardBtn.click());
  if (els.miniAgentsBtn) els.miniAgentsBtn.addEventListener('click', () => els.openAgentsBtn.click());
  if (els.miniSaasBtn) els.miniSaasBtn.addEventListener('click', () => els.openSaasAdminBtn.click());
  if (els.miniCampaignsBtn) els.miniCampaignsBtn.addEventListener('click', () => els.openCampaignsBtn.click());
  if (els.miniManageChannelsBtn) els.miniManageChannelsBtn.addEventListener('click', () => els.openManageChannelsBtn.click());
  if (els.miniServerStatusBtn) els.miniServerStatusBtn.addEventListener('click', () => openServerStatusPage());

  // Sound toggle
  els.soundToggleBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem('omnichat_sound', state.soundEnabled ? 'on' : 'off');
    updateSoundButtonUI();
    if (state.soundEnabled) {
      playNotificationSound('line');
      showToast('เปิดเสียงแจ้งเตือนข้อความใหม่แล้ว');
    } else {
      showToast('ปิดเสียงแจ้งเตือนแล้ว');
    }
  });

  // Top notification buttons: jump to platform unread chats
  const jumpToPlatformUnread = async (platform) => {
    state.filter.platform = platform;
    state.filter.channelId = 'all';
    state.filter.box = 'unreplied';
    syncTopNavActive();
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.box === 'unreplied'));
    renderChannels();
    await loadConversations();
    const firstUnread = state.conversations.find((c) => Number(c.unread_count || 0) > 0);
    if (firstUnread) {
      await selectConversation(firstUnread.id);
    }
  };
  els.lineNotifyBtn.addEventListener('click', () => jumpToPlatformUnread('line'));
  els.fbNotifyBtn.addEventListener('click', () => jumpToPlatformUnread('facebook'));

  els.toggleBulkSelectBtn?.addEventListener('click', () => {
    state.bulkSelectMode = !state.bulkSelectMode;
    state.bulkSelectedIds.clear();
    state.bulkLastClickedIdx = -1;
    updateBulkSelectBarUI();
    renderConversations();
  });
  els.bulkCancelBtn?.addEventListener('click', exitBulkSelectMode);
  els.bulkSelectAllBtn?.addEventListener('click', () => {
    const visibleIds = (state.conversations || []).map((c) => c.id);
    const allSelected = visibleIds.length > 0 && state.bulkSelectedIds.size === visibleIds.length;
    state.bulkSelectedIds.clear();
    if (!allSelected) {
      for (const id of visibleIds) state.bulkSelectedIds.add(id);
    }
    updateBulkSelectBarUI();
    renderConversations();
  });
  els.bulkMarkRepliedBtn?.addEventListener('click', async () => {
    const ids = Array.from(state.bulkSelectedIds);
    if (ids.length === 0) return;
    const isRepliedBox = state.filter?.box === 'replied';
    const targetReplied = !isRepliedBox;
    if (ids.length >= 10) {
      const ok = window.confirm(
        targetReplied
          ? `ยืนยันทำเครื่องหมาย "ไม่ต้องตอบ / ตอบแล้ว" ทั้งหมด ${ids.length} แชทใช่หรือไม่?`
          : `ยืนยันย้ายกลับกล่อง "รอตอบ" ทั้งหมด ${ids.length} แชทใช่หรือไม่?`
      );
      if (!ok) return;
    }
    els.bulkMarkRepliedBtn.disabled = true;
    try {
      const res = await api('/api/conversations/bulk-replied', {
        method: 'POST',
        body: JSON.stringify({ conversationIds: ids, isReplied: targetReplied }),
      });
      exitBulkSelectMode();
      await loadConversations();
      if (state.activeConversationId && ids.includes(state.activeConversationId)) {
        const fresh = await api(`/api/conversations/${state.activeConversationId}/messages`);
        state.activeMessages = fresh.messages;
        renderActiveChat(fresh.conversation);
      }
      showToast(
        targetReplied
          ? `✓ ทำเครื่องหมายไม่ต้องตอบ / ตอบแล้ว ${res.updatedCount} แชทเรียบร้อย!`
          : `↩ ย้ายกลับกล่องรอตอบ ${res.updatedCount} แชทเรียบร้อย`
      );
    } catch (err) {
      showToast(`ทำรายการไม่สำเร็จ: ${err.message}`);
      updateBulkSelectBarUI();
    }
  });

  // Close active chat via Esc (respecting slash menu, sticker picker, info drawer & open dialogs first)
  els.closeChatBtn.addEventListener('click', closeActiveConversation);
  els.toggleInfoPanelBtn?.addEventListener('click', toggleInfoPanel);
  els.closeInfoPanelBtn?.addEventListener('click', closeInfoDrawer);
  els.infoPanelBackdrop?.addEventListener('click', closeInfoDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.bulkSelectMode) {
      e.preventDefault();
      exitBulkSelectMode();
      return;
    }
    if (els.infoPanel?.classList.contains('drawer-open')) {
      e.preventDefault();
      closeInfoDrawer();
      return;
    }
    if (!els.stickerPickerPopover.classList.contains('hidden')) {
      e.preventDefault();
      els.stickerPickerPopover.classList.add('hidden');
      return;
    }
    if (!els.slashMenu.classList.contains('hidden')) {
      e.preventDefault();
      hideSlashMenu();
      return;
    }
    if (
      els.simulatorDialog.open ||
      els.addChannelDialog.open ||
      els.addQuickReplyDialog.open ||
      els.manageQuickRepliesDialog.open ||
      els.changePwDialog.open ||
      els.lightboxDialog.open ||
      els.soidaoDialog?.open ||
      els.submitSlipDialog?.open ||
      els.slipQueueDialog?.open
    ) {
      return;
    }
    const openPage = getActiveWorkspacePage();
    if (openPage) {
      e.preventDefault();
      closeAllWorkspacePages();
      return;
    }
    if (state.activeConversationId) {
      e.preventDefault();
      closeActiveConversation();
    }
  });

  // Floating jump-to-latest button inside chat thread
  els.jumpNewMsgBtn.addEventListener('click', () => {
    els.messageList.scrollTop = els.messageList.scrollHeight;
    els.jumpNewMsgBtn.classList.add('hidden');
  });
  els.messageList.addEventListener('scroll', () => {
    const nearBottom =
      els.messageList.scrollHeight - els.messageList.scrollTop - els.messageList.clientHeight < 40;
    if (nearBottom) els.jumpNewMsgBtn.classList.add('hidden');
  });

  // Top platform filters
  document.querySelectorAll('.nav-item[data-filter-platform]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeAllWorkspacePages({ skipSync: true });
      state.filter.platform = btn.dataset.filterPlatform;
      state.filter.channelId = 'all';
      syncTopNavActive();
      renderChannels();
      loadConversations();
    });
  });

  // Inbox box tabs (รอตอบ / ตอบแล้ว / ปิดงาน / ทั้งหมด)
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter.box = btn.dataset.box;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      loadConversations();
    });
  });

  // Search debounce (Full-text chat message search + sender scope filter)
  let searchTimer;
  els.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filter.q = els.searchInput.value;
      if (!state.filter.q.trim()) {
        state.filter.searchScope = 'all';
      }
      syncSearchScopeBarUI();
      loadConversations({ allowAutoSwitchAll: true });
      if (state.activeConversation) {
        renderActiveChat(state.activeConversation);
      }
    }, 220);
  });

  els.searchScopeBar?.querySelectorAll('[data-search-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter.searchScope = btn.dataset.searchScope || 'all';
      syncSearchScopeBarUI();
      loadConversations({ allowAutoSwitchAll: true });
    });
  });

  els.clearSearchBtn?.addEventListener('click', () => {
    els.searchInput.value = '';
    state.filter.q = '';
    state.filter.searchScope = 'all';
    state.focusMessageId = null;
    syncSearchScopeBarUI();
    loadConversations();
    if (state.activeConversation) {
      renderActiveChat(state.activeConversation);
    }
    els.searchInput.focus();
  });

  // Login Form + Quick Demo Fill
  document.querySelectorAll('.demo-cred-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.loginEmail.value = btn.dataset.demoEmail;
      els.loginPassword.value = btn.dataset.demoPass;
      els.loginErrorBox.classList.add('hidden');
      els.loginForm.requestSubmit();
    });
  });

  let pendingTotpChallenge = null;
  let pendingTotpSetupToken = null;
  let lastGeneratedRecoveryCodes = [];

  const resetLoginTotpStep = () => {
    pendingTotpChallenge = null;
    els.loginTotpForm?.classList.add('hidden');
    els.loginTotpErrorBox?.classList.add('hidden');
    if (els.loginTotpCode) els.loginTotpCode.value = '';
    els.loginForm.classList.remove('hidden');
    if (!state.isProduction) els.loginDemoBox?.classList.remove('hidden');
  };

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginErrorBox.classList.add('hidden');
    els.loginSubmitBtn.disabled = true;
    els.loginSubmitBtn.textContent = 'กำลังเข้าสู่ระบบ...';
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: els.loginEmail.value.trim(),
          password: els.loginPassword.value,
        }),
      });
      els.loginPassword.value = '';
      if (res.requiresTotp && res.challengeToken) {
        pendingTotpChallenge = res.challengeToken;
        els.loginForm.classList.add('hidden');
        els.loginDemoBox?.classList.add('hidden');
        els.loginTotpErrorBox.classList.add('hidden');
        els.loginTotpHint.textContent = `บัญชี ${res.email} เปิดใช้ 2FA — กรอกรหัส 6 หลักจากแอป Authenticator หรือรหัสสำรอง`;
        els.loginTotpForm.classList.remove('hidden');
        els.loginTotpCode.value = '';
        els.loginTotpCode.focus();
        return;
      }
      await startAuthenticatedSession(res.user);
    } catch (err) {
      els.loginErrorBox.textContent = err.message;
      els.loginErrorBox.classList.remove('hidden');
    } finally {
      els.loginSubmitBtn.disabled = false;
      els.loginSubmitBtn.textContent = 'เข้าสู่ระบบ';
    }
  });

  if (els.loginTotpBackBtn) {
    els.loginTotpBackBtn.addEventListener('click', () => {
      resetLoginTotpStep();
      els.loginPassword.focus();
    });
  }

  if (els.loginTotpForm) {
    els.loginTotpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingTotpChallenge) {
        resetLoginTotpStep();
        return;
      }
      els.loginTotpErrorBox.classList.add('hidden');
      els.loginTotpSubmitBtn.disabled = true;
      els.loginTotpSubmitBtn.textContent = 'กำลังตรวจสอบรหัส...';
      try {
        const res = await api('/api/auth/verify-2fa', {
          method: 'POST',
          body: JSON.stringify({
            challengeToken: pendingTotpChallenge,
            code: els.loginTotpCode.value.trim(),
          }),
        });
        resetLoginTotpStep();
        await startAuthenticatedSession(res.user);
        if (res.usedRecoveryCode) {
          showToast(`เข้าสู่ระบบด้วยรหัสสำรองสำเร็จ (เหลือรหัสสำรองอีก ${res.remainingRecoveryCodes} ชุด)`);
        }
      } catch (err) {
        els.loginTotpErrorBox.textContent = err.message;
        els.loginTotpErrorBox.classList.remove('hidden');
        els.loginTotpCode.select();
      } finally {
        els.loginTotpSubmitBtn.disabled = false;
        els.loginTotpSubmitBtn.textContent = 'ยืนยันและเข้าสู่ระบบ';
      }
    });
  }

  // Logout
  els.logoutBtn.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    resetLoginTotpStep();
    showLoginScreen();
    showToast('ออกจากระบบเรียบร้อยแล้ว');
  });

  // Account Security Modal (2FA Authenticator + Change Own Password)
  const renderSecurityModalState = ({ keepRecoveryBox = false } = {}) => {
    const enabled = Boolean(state.currentUser?.totp_enabled);
    if (els.totpStatusPill) {
      els.totpStatusPill.textContent = enabled ? '🟢 เปิดใช้งาน 2FA อยู่แล้ว' : 'ยังไม่เปิดใช้';
      els.totpStatusPill.className = `totp-status-pill ${enabled ? 'on' : 'off'}`;
    }
    els.totpOffPanel?.classList.toggle('hidden', enabled);
    els.totpOnPanel?.classList.toggle('hidden', !enabled);
    els.totpSetupPanel?.classList.add('hidden');
    els.totpDisableForm?.classList.add('hidden');
    if (!keepRecoveryBox) {
      els.totpRecoveryBox?.classList.add('hidden');
      lastGeneratedRecoveryCodes = [];
    }
    pendingTotpSetupToken = null;
  };

  const openOwnProfileModal = () => {
    els.changePwForm.reset();
    els.totpEnableForm?.reset();
    els.totpDisableForm?.reset();
    if (els.profileDisplayNameInput) els.profileDisplayNameInput.value = state.currentUser?.display_name || '';
    if (els.profileFullNameInput) els.profileFullNameInput.value = state.currentUser?.full_name || '';
    if (els.profileBirthDateInput) els.profileBirthDateInput.value = state.currentUser?.birth_date || '';
    renderSecurityModalState();
    els.changePwDialog.showModal();
  };

  els.openChangePwBtn.addEventListener('click', openOwnProfileModal);

  const sidebarUserCard = document.querySelector('.sidebar-footer .user-card');
  if (sidebarUserCard) {
    sidebarUserCard.style.cursor = 'pointer';
    sidebarUserCard.title = 'คลิกเพื่อแก้ไขข้อมูลส่วนตัว 2FA และรหัสผ่านของฉัน';
    sidebarUserCard.addEventListener('click', () => {
      if (els.appShell.classList.contains('sidebar-collapsed')) return;
      openOwnProfileModal();
    });
  }

  els.selfProfileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (els.saveProfileBtn) els.saveProfileBtn.disabled = true;
    try {
      const res = await api('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: els.profileDisplayNameInput?.value.trim() || '',
          fullName: els.profileFullNameInput?.value.trim() || '',
          birthDate: els.profileBirthDateInput?.value.trim() || '',
        }),
      });
      if (res.user) {
        state.currentUser = res.user;
        renderCurrentUserCard();
      }
      showToast('บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`บันทึกไม่สำเร็จ: ${err.message}`);
    } finally {
      if (els.saveProfileBtn) els.saveProfileBtn.disabled = false;
    }
  });

  if (els.startTotpSetupBtn) {
    els.startTotpSetupBtn.addEventListener('click', async () => {
      els.startTotpSetupBtn.disabled = true;
      els.startTotpSetupBtn.textContent = 'กำลังสร้าง QR Code...';
      try {
        const res = await api('/api/auth/2fa/setup', { method: 'POST' });
        pendingTotpSetupToken = res.setupToken;
        els.totpQrBox.innerHTML = res.qrSvg;
        els.totpSecretText.textContent = res.formattedSecret || res.secret;
        els.totpSecretText.dataset.rawSecret = res.secret;
        els.totpEnableForm.reset();
        els.totpOffPanel.classList.add('hidden');
        els.totpSetupPanel.classList.remove('hidden');
        els.totpEnablePwInput.focus();
      } catch (err) {
        showToast(`ไม่สามารถเริ่มตั้งค่า 2FA ได้: ${err.message}`);
      } finally {
        els.startTotpSetupBtn.disabled = false;
        els.startTotpSetupBtn.textContent = '🔐 เปิดใช้งาน 2FA (สแกน QR Code)';
      }
    });
  }

  if (els.copyTotpSecretBtn) {
    els.copyTotpSecretBtn.addEventListener('click', async () => {
      const raw = els.totpSecretText.dataset.rawSecret || els.totpSecretText.textContent;
      try {
        await navigator.clipboard.writeText(raw);
        showToast('คัดลอกรหัสตั้งค่า 2FA แล้ว');
      } catch {
        showToast('คัดลอกไม่สำเร็จ กรุณาคลุมดำคัดลอกเอง');
      }
    });
  }

  if (els.cancelTotpSetupBtn) {
    els.cancelTotpSetupBtn.addEventListener('click', () => renderSecurityModalState());
  }

  if (els.totpEnableForm) {
    els.totpEnableForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingTotpSetupToken) {
        showToast('กรุณากดสร้าง QR Code ใหม่อีกครั้ง');
        return;
      }
      try {
        const res = await api('/api/auth/2fa/enable', {
          method: 'POST',
          body: JSON.stringify({
            setupToken: pendingTotpSetupToken,
            currentPassword: els.totpEnablePwInput.value,
            code: els.totpEnableCodeInput.value.trim(),
          }),
        });
        state.currentUser = res.user;
        renderCurrentUserCard();
        lastGeneratedRecoveryCodes = res.recoveryCodes || [];
        els.totpRecoveryGrid.replaceChildren(
          ...lastGeneratedRecoveryCodes.map((code) => {
            const item = document.createElement('div');
            item.className = 'totp-recovery-item';
            item.textContent = code;
            return item;
          })
        );
        renderSecurityModalState({ keepRecoveryBox: true });
        els.totpRecoveryBox.classList.remove('hidden');
        showToast('เปิดใช้งาน 2FA สำเร็จ! กรุณาบันทึกรหัสสำรองไว้ด้วย');
      } catch (err) {
        showToast(`เปิดใช้งาน 2FA ไม่สำเร็จ: ${err.message}`);
      }
    });
  }

  if (els.copyRecoveryCodesBtn) {
    els.copyRecoveryCodesBtn.addEventListener('click', async () => {
      if (!lastGeneratedRecoveryCodes.length) return;
      try {
        await navigator.clipboard.writeText(
          `DmCare 2FA Recovery Codes (${state.currentUser?.email || ''}):\n${lastGeneratedRecoveryCodes.join('\n')}`
        );
        showToast('คัดลอกรหัสสำรองทั้ง 8 ชุดแล้ว');
      } catch {
        showToast('คัดลอกไม่สำเร็จ กรุณาจดหรือแคปหน้าจอเก็บไว้');
      }
    });
  }

  if (els.openDisableTotpBtn) {
    els.openDisableTotpBtn.addEventListener('click', () => {
      els.totpDisableForm.reset();
      els.totpDisableForm.classList.remove('hidden');
      els.totpDisablePwInput.focus();
    });
  }

  if (els.cancelTotpDisableBtn) {
    els.cancelTotpDisableBtn.addEventListener('click', () => {
      els.totpDisableForm.classList.add('hidden');
    });
  }

  if (els.totpDisableForm) {
    els.totpDisableForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/auth/2fa/disable', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: els.totpDisablePwInput.value,
            code: els.totpDisableCodeInput.value.trim(),
          }),
        });
        state.currentUser = res.user;
        renderCurrentUserCard();
        renderSecurityModalState();
        showToast('ปิดการใช้งาน 2FA เรียบร้อยแล้ว');
      } catch (err) {
        showToast(`ปิด 2FA ไม่สำเร็จ: ${err.message}`);
      }
    });
  }

  els.changePwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: els.curPwInput.value,
          newPassword: els.newPwInput.value,
        }),
      });
      els.changePwForm.reset();
      els.changePwDialog.close();
      showToast('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`เปลี่ยนรหัสไม่สำเร็จ: ${err.message}`);
    }
  });

  // Team, Custom Roles & Department Management (Tier 0, Tier 1 & Tier 2)
  els.openAgentsBtn.addEventListener('click', async () => {
    els.agentEditorForm.classList.add('hidden');
    els.roleEditorForm?.classList.add('hidden');
    els.deptEditorForm?.classList.add('hidden');
    const canFullManage = hasUserPerm(state.currentUser, 'can_manage_agents');
    els.agTabRolesBtn?.classList.toggle('hidden', !canFullManage);
    els.agTabDeptsBtn?.classList.toggle('hidden', !canFullManage);
    els.openNewAgentFormBtn?.classList.toggle('hidden', !canFullManage);
    switchAgentsDialogTab('staff');
    openWorkspacePage(els.agentsDialog, els.openAgentsBtn);
    if (canFullManage) {
      await Promise.all([loadRolesManagementList(), loadAgentsManagementList(), loadDepartmentsManagementList()]);
    } else {
      await loadAgentsManagementList();
    }
  });
  els.agTabStaffBtn?.addEventListener('click', () => switchAgentsDialogTab('staff'));
  els.agTabRolesBtn?.addEventListener('click', async () => {
    switchAgentsDialogTab('roles');
    await loadRolesManagementList();
  });
  els.agTabDeptsBtn?.addEventListener('click', async () => {
    switchAgentsDialogTab('departments');
    await loadDepartmentsManagementList();
  });
  els.openNewRoleFormBtn?.addEventListener('click', () => openRoleEditor(null));
  els.cancelRoleEditorBtn?.addEventListener('click', () => {
    els.roleEditorForm?.classList.add('hidden');
    state.editingRoleId = null;
  });
  els.roleMatrixResetBtn?.addEventListener('click', () => {
    state.roleMatrixDraft = {};
    renderRolesList();
  });
  els.roleMatrixSaveBtn?.addEventListener('click', async () => {
    const dirty = getRoleMatrixDirtyCells();
    if (dirty.length === 0) return;
    const touchedRoleIds = Array.from(new Set(dirty.map((d) => d.roleId)));
    const updates = touchedRoleIds.map((roleId) => {
      const roleObj = (state.roles || []).find((r) => r.id === roleId);
      const draft = state.roleMatrixDraft?.[roleId] || {};
      const nextPerms = {};
      for (const def of ROLE_PERMISSION_DEFS) {
        nextPerms[def.key] = getEffectiveRolePerm(roleObj, def.key, draft);
      }
      return { id: roleId, permissions: nextPerms };
    });
    try {
      els.roleMatrixSaveBtn.disabled = true;
      const res = await api('/api/roles/matrix', {
        method: 'PUT',
        body: JSON.stringify({ updates }),
      });
      state.roles = res.roles || state.roles;
      state.roleMatrixDraft = {};
      renderRolesList();
      await loadAgentsManagementList();
      showToast(`💾 บันทึก Permission Matrix (${res.updatedCount || updates.length} Role) เรียบร้อยแล้ว`);
    } catch (err) {
      showToast(`บันทึก Permission Matrix ไม่สำเร็จ: ${err.message}`);
    } finally {
      els.roleMatrixSaveBtn.disabled = false;
    }
  });
  els.agPermMatrixResetBtn?.addEventListener('click', () => {
    for (const def of ROLE_PERMISSION_DEFS) {
      if (def.key === 'can_see_all_channels') continue;
      state.agentPermOverridesDraft[def.key] = null;
    }
    renderAgentPermMatrix();
  });
  els.roleEditorForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: els.roleNameInput.value.trim(),
      color: els.roleColorInput?.value || '#475569',
      permissions: readPermCheckboxes(els.rolePermCheckboxes, { includeFalse: true }),
    };
    try {
      if (state.editingRoleId) {
        await api(`/api/roles/${state.editingRoleId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(`อัปเดต Role "${payload.name}" เรียบร้อยแล้ว`);
      } else {
        await api('/api/roles', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`สร้าง Role "${payload.name}" เรียบร้อยแล้ว`);
      }
      els.roleEditorForm.classList.add('hidden');
      state.editingRoleId = null;
      await Promise.all([loadRolesManagementList(), loadAgentsManagementList()]);
    } catch (err) {
      showToast(`บันทึก Role ไม่สำเร็จ: ${err.message}`);
    }
  });
  els.openNewDeptFormBtn?.addEventListener('click', () => openDepartmentEditor(null));
  els.cancelDeptEditorBtn?.addEventListener('click', () => {
    els.deptEditorForm?.classList.add('hidden');
    state.editingDepartmentId = null;
  });
  els.deptEditorForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const memberIds = Array.from(
      els.deptMemberCheckboxes?.querySelectorAll('input[type="checkbox"]:checked') || []
    ).map((cb) => cb.value);
    const payload = {
      name: els.deptNameInput.value.trim(),
      color: els.deptColorInput?.value || '#7c3aed',
      memberIds,
    };
    try {
      if (state.editingDepartmentId) {
        await api(`/api/departments/${state.editingDepartmentId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(`อัปเดตฝ่าย "${payload.name}" เรียบร้อยแล้ว`);
      } else {
        await api('/api/departments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`สร้างฝ่าย "${payload.name}" เรียบร้อยแล้ว`);
      }
      els.deptEditorForm.classList.add('hidden');
      state.editingDepartmentId = null;
      await Promise.all([loadDepartmentsManagementList(), loadAgentsManagementList()]);
    } catch (err) {
      showToast(`บันทึกฝ่ายไม่สำเร็จ: ${err.message}`);
    }
  });
  els.openNewAgentFormBtn.addEventListener('click', () => openAgentEditor(null));
  els.agSearchInput?.addEventListener('input', () => {
    state.agSearch = els.agSearchInput.value;
    renderAgentsManagementList();
  });
  els.cancelAgentEditorBtn.addEventListener('click', () => els.agentEditorForm.classList.add('hidden'));
  els.agRoleSelect.addEventListener('change', () => toggleAgentShopsVisibility(true));
  els.agShopScopeSelect?.addEventListener('change', () => toggleAgentShopsVisibility(false));

  // Quick Shop Roster Assignment Modal bindings (Tier 0-2)
  els.assignShopsCloseX?.addEventListener('click', () => els.assignShopsDialog?.close());
  els.assignShopsCancelBtn?.addEventListener('click', () => els.assignShopsDialog?.close());
  els.assignShopsScopeAllBtn?.addEventListener('click', () => setAssignShopsScopeUI('all'));
  els.assignShopsScopeSelBtn?.addEventListener('click', () => setAssignShopsScopeUI('selected'));
  els.assignShopsSelectAllBtn?.addEventListener('click', () => {
    els.assignShopsCheckboxes?.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = true; });
  });
  els.assignShopsClearBtn?.addEventListener('click', () => {
    els.assignShopsCheckboxes?.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
  });
  els.assignShopsSaveBtn?.addEventListener('click', async () => {
    const targetId = state.assignShopsTargetId;
    if (!targetId) return;
    const channelIds = state.assignShopsScope === 'selected'
      ? Array.from(els.assignShopsCheckboxes.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => cb.value)
      : [];
    try {
      els.assignShopsSaveBtn.disabled = true;
      await api(`/api/agents/${targetId}/shops`, {
        method: 'PATCH',
        body: JSON.stringify({
          shopScope: state.assignShopsScope,
          channelIds,
        }),
      });
      els.assignShopsDialog?.close();
      await loadAgentsManagementList();
      if (targetId === state.currentUser?.id) {
        await refreshSessionBootstrap();
        await loadConversations();
      }
      showToast(
        state.assignShopsScope === 'all'
          ? 'อัปเดตสิทธิ์เป็น "เห็นทุกร้าน" เรียบร้อยแล้ว 🏪'
          : `บันทึกร้านค้าที่รับผิดชอบ (${channelIds.length} ร้าน) เรียบร้อยแล้ว 🏪`
      );
    } catch (err) {
      showToast(`บันทึกร้านค้าไม่สำเร็จ: ${err.message}`);
    } finally {
      els.assignShopsSaveBtn.disabled = false;
    }
  });

  els.agentEditorForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const shopScope = els.agShopScopeSelect ? els.agShopScopeSelect.value : 'all';
    const checkedChannels = shopScope === 'selected'
      ? Array.from(els.agShopCheckboxes.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => cb.value)
      : [];
    const payload = {
      displayName: els.agNameInput.value.trim(),
      email: els.agEmailInput.value.trim(),
      roleId: els.agRoleSelect.disabled ? undefined : els.agRoleSelect.value,
      jobTitle: els.agJobTitleInput ? els.agJobTitleInput.value.trim() : '',
      department: els.agDeptSelect ? els.agDeptSelect.value : '',
      shopScope: els.agRoleSelect.disabled ? undefined : shopScope,
      channelIds: checkedChannels,
    };
    if (state.currentUser?.is_super_admin) {
      payload.fullName = els.agFullNameInput ? els.agFullNameInput.value.trim() : '';
      payload.birthDate = els.agBirthDateInput ? els.agBirthDateInput.value.trim() : '';
    }
    if (!els.agRoleSelect.disabled && els.agPermMatrixSection && !els.agPermMatrixSection.classList.contains('hidden')) {
      const permissionPatch = {};
      for (const def of ROLE_PERMISSION_DEFS) {
        if (def.key === 'can_see_all_channels') continue;
        const val = state.agentPermOverridesDraft?.[def.key];
        if (val === true || val === false || val === null) {
          permissionPatch[def.key] = val;
        }
      }
      if (Object.keys(permissionPatch).length > 0) {
        payload.permissionPatch = permissionPatch;
      }
    }
    if (els.agPasswordInput.value) {
      payload.password = els.agPasswordInput.value;
    }

    try {
      const savedAgentId = state.editingAgentId;
      if (state.editingAgentId) {
        await api(`/api/agents/${state.editingAgentId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('อัปเดตสิทธิ์แอดมินเรียบร้อย');
      } else {
        await api('/api/agents', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('เพิ่มบัญชีแอดมินใหม่เรียบร้อย');
      }
      els.agentEditorForm.classList.add('hidden');
      state.editingAgentId = null;
      await loadAgentsManagementList();
      if (savedAgentId && savedAgentId === state.currentUser?.id) {
        await refreshSessionBootstrap();
      }
    } catch (err) {
      showToast(`บันทึกไม่สำเร็จ: ${err.message}`);
    }
  });

  els.markRepliedBtn.addEventListener('click', async () => {
    if (!state.activeConversation) return;
    const nextReplied = !Boolean(state.activeConversation.is_replied);
    await updateActiveConvMeta({ isReplied: nextReplied });
    showToast(
      nextReplied
        ? 'ทำเครื่องหมาย "อ่านแล้ว / ไม่ต้องตอบ" — ย้ายไปกล่อง "ตอบแล้ว" เรียบร้อย'
        : 'ย้ายแชทกลับไปที่กล่อง "รอตอบ" แล้ว'
    );
  });

  // Sticker picker toggle (auto-selects FB/Emoji tab on Facebook chats and Brown on LINE chats)
  els.openStickerPickerBtn.addEventListener('click', () => {
    if (els.stickerPickerPopover.classList.contains('hidden')) {
      if (state.activeConversation?.platform === 'facebook' && !['fb_emoji', 'custom'].includes(activeStickerPackId)) {
        activeStickerPackId = 'fb_emoji';
      }
      renderStickerPicker();
      els.stickerPickerPopover.classList.remove('hidden');
    } else {
      els.stickerPickerPopover.classList.add('hidden');
    }
  });
  els.closeStickerPickerBtn.addEventListener('click', () => {
    els.stickerPickerPopover.classList.add('hidden');
  });
  els.uploadCustomStickerBtn.addEventListener('click', () => els.customStickerFileInput.click());
  els.customStickerFileInput.addEventListener('change', async () => {
    const file = els.customStickerFileInput.files?.[0];
    els.customStickerFileInput.value = '';
    if (!file) return;
    try {
      showToast('กำลังอัปโหลดสติกเกอร์ของร้าน...');
      const dataUrl = await fileToDataUrl(file);
      const uploaded = await api('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      const created = await api('/api/stickers', {
        method: 'POST',
        body: JSON.stringify({ label: file.name.replace(/\.[^.]+$/, ''), mediaUrl: uploaded.url }),
      });
      state.customStickers = [created.sticker, ...(state.customStickers || [])];
      activeStickerPackId = 'custom';
      renderStickerPicker();
      showToast('เพิ่มสติกเกอร์ของร้านเรียบร้อยแล้ว!');
    } catch (err) {
      showToast(`อัปโหลดสติกเกอร์ไม่สำเร็จ: ${err.message}`);
    }
  });

  els.escalateBtn.addEventListener('click', async () => {
    if (!state.activeConversation) return;
    const nextStatus = state.activeConversation.status === 'pending' ? 'open' : 'pending';
    await updateActiveConvMeta({ status: nextStatus });
    showToast(
      nextStatus === 'pending'
        ? 'ย้ายแชทไปโฟลเดอร์ "🚩 ต้องดำเนินการ" เรียบร้อยแล้ว'
        : 'นำแชทออกจากโฟลเดอร์ "ต้องดำเนินการ" เรียบร้อยแล้ว'
    );
  });

  els.assignAgentSelect.addEventListener('change', () => {
    updateActiveConvMeta({ assignedAgentId: els.assignAgentSelect.value || null });
  });

  els.convStatusSelect.addEventListener('change', () => {
    updateActiveConvMeta({ status: els.convStatusSelect.value });
  });

  // Image Attach Button + Multi-File Input + Cancel
  els.attachImageBtn.addEventListener('click', () => els.imageFileInput.click());
  els.addMorePendingImageBtn?.addEventListener('click', () => els.imageFileInput.click());
  els.imageFileInput.addEventListener('change', async () => {
    const files = Array.from(els.imageFileInput.files || []);
    els.imageFileInput.value = '';
    if (files.length > 0) await handleImageFiles(files);
  });
  els.cancelPendingImageBtn.addEventListener('click', () => {
    state.pendingImages = [];
    renderPendingImage();
    renderPendingBundleBar();
  });

  // Paste image(s) (Ctrl+V / Cmd+V) straight into chat textarea (appends to multi-image strip)
  els.replyInput.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (imgFiles.length > 0) {
      e.preventDefault();
      await handleImageFiles(imgFiles);
    }
  });

  // Drag & Drop single or multiple images onto active chat workspace
  let dragDepth = 0;
  els.chatWorkspace.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    els.dropOverlay.classList.remove('hidden');
  });
  els.chatWorkspace.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });
  els.chatWorkspace.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.classList.add('hidden');
  });
  els.chatWorkspace.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.add('hidden');
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) await handleImageFiles(files);
  });

  // Lightbox backdrop click to close
  els.lightboxDialog.addEventListener('click', (e) => {
    if (e.target === els.lightboxDialog) els.lightboxDialog.close();
  });

  // Slash Command menu + Typing presence broadcast
  els.replyInput.addEventListener('input', () => {
    updateSlashMenu();
    if (!state.activeConversationId) return;
    const hasText = els.replyInput.value.trim().length > 0;
    clearTimeout(typingIdleTimer);
    if (!hasText) {
      reportPresence({ conversationId: state.activeConversationId, isTyping: false });
      return;
    }
    reportPresence({ conversationId: state.activeConversationId, isTyping: true });
    typingIdleTimer = setTimeout(() => {
      if (state.activeConversationId) {
        reportPresence({ conversationId: state.activeConversationId, isTyping: false });
      }
    }, 3500);
  });

  els.replyInput.addEventListener('blur', () => {
    clearTimeout(typingIdleTimer);
    if (state.activeConversationId && lastPresenceSent.isTyping) {
      reportPresence({ conversationId: state.activeConversationId, isTyping: false });
    }
  });

  els.replyInput.addEventListener('keydown', (e) => {
    const slashOpen = !els.slashMenu.classList.contains('hidden');
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.slashSelectedIndex = (state.slashSelectedIndex + 1) % state.slashMatches.length;
        renderSlashMenu();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.slashSelectedIndex =
          (state.slashSelectedIndex - 1 + state.slashMatches.length) % state.slashMatches.length;
        renderSlashMenu();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applySlashSelection();
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.isComposing) return;
      const cfg = getOrgBundleConfig();
      if (cfg.enabled) {
        const text = els.replyInput.value.trim();
        const pendingImgs = [...(state.pendingImages || [])];
        const hasCurrent = Boolean(text || pendingImgs.length > 0);
        const queuedCount = countAtomicBubbles(state.pendingQueuedBubbles);

        // 1) Empty input + queued bubbles -> send all immediately!
        if (!hasCurrent && queuedCount > 0) {
          flushPendingBundleNow({ includeComposer: false });
          return;
        }
        // 2) Input has content -> queue into bundle (auto-send immediately if hitting LINE's 5-bubble cap)
        if (hasCurrent) {
          const addingCount = pendingImgs.length + (text ? 1 : 0);
          if (queuedCount + addingCount >= 5) {
            flushPendingBundleNow({ includeComposer: true });
            return;
          }
          for (const imgObj of pendingImgs) {
            if (imgObj?.url) state.pendingQueuedBubbles.push({ text: '', mediaUrl: imgObj.url });
          }
          if (text) state.pendingQueuedBubbles.push({ text, mediaUrl: null });
          bundleTargetConvId = state.activeConversationId;
          els.replyInput.value = '';
          state.pendingImages = [];
          renderPendingImage();
          startOrResetBundleCountdown();
          renderPendingBundleBar();
          return;
        }
        return;
      }
      els.replyForm.requestSubmit();
    }
  });

  // Queue current text/image(s) into 1-coupon multi-bubble bundle (up to 5 atomic LINE bubbles)
  els.queueBubbleBtn?.addEventListener('click', () => {
    const text = els.replyInput.value.trim();
    const pendingImgs = [...(state.pendingImages || [])];
    if (!text && pendingImgs.length === 0) {
      showToast('พิมพ์ข้อความหรือแนบรูปก่อน แล้วค่อยกด "+ บอลลูน" เพื่อมัดรวมส่งฟรีครับ');
      els.replyInput?.focus();
      return;
    }
    const currentCount = countAtomicBubbles(state.pendingQueuedBubbles);
    const addingCount = pendingImgs.length + (text ? 1 : 0);
    if (currentCount + addingCount > 5) {
      showToast('LINE รองรับสูงสุด 5 บอลลูนต่อ 1 คูปองฟรี — กด "ส่งข้อความ" ได้เลยครับ');
      return;
    }
    for (const imgObj of pendingImgs) {
      if (imgObj?.url) state.pendingQueuedBubbles.push({ text: '', mediaUrl: imgObj.url });
    }
    if (text) state.pendingQueuedBubbles.push({ text, mediaUrl: null });
    bundleTargetConvId = state.activeConversationId;
    els.replyInput.value = '';
    state.pendingImages = [];
    renderPendingImage();
    startOrResetBundleCountdown();
    renderPendingBundleBar();
    els.replyInput?.focus();
    const cfgAfterAdd = getOrgBundleConfig();
    showToast(
      cfgAfterAdd.mode === 'auto'
        ? `เพิ่มเข้าคิวมัดรวมฟรีแล้ว (${countAtomicBubbles(state.pendingQueuedBubbles)}/5 บอลลูน) — ส่งอัตโนมัติใน ${cfgAfterAdd.delaySec} วิ`
        : `เพิ่มเข้าชุดส่งฟรีแล้ว (${countAtomicBubbles(state.pendingQueuedBubbles)}/5 บอลลูน) — พิมพ์บอลลูนถัดไปหรือกดส่งได้เลย!`
    );
  });
  els.flushPendingBundleNowBtn?.addEventListener('click', () => {
    flushPendingBundleNow({ includeComposer: true });
  });
  els.clearPendingBundleBtn?.addEventListener('click', () => {
    stopBundleCountdown();
    state.pendingQueuedBubbles = [];
    state.pendingQuickButtons = [];
    bundleTargetConvId = null;
    renderPendingBundleBar();
    showToast('ยกเลิกคิวส่งข้อความแล้ว');
  });
  els.addQrExtraBubbleBtn?.addEventListener('click', () => {
    if (state.qrModalExtraBubbles.length >= 4) {
      showToast('เพิ่มได้สูงสุดรวม 5 บอลลูน (ตามข้อจำกัดของ LINE API)');
      return;
    }
    state.qrModalExtraBubbles.push({ text: '', mediaUrl: null });
    renderQrModalExtraBubbles();
  });
  els.qrQuickButtonsInput?.addEventListener('input', renderQrModalQuickButtonsPreview);

  // Reply submit (single or multi-bubble 1-coupon + optional LINE Quick Reply buttons)
  els.replyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeConversationId) return;
    const cfg = getOrgBundleConfig();
    const text = els.replyInput.value.trim();
    const pendingImgs = [...(state.pendingImages || [])];
    const hasCurrent = Boolean(text || pendingImgs.length > 0);
    const queuedCount = countAtomicBubbles(state.pendingQueuedBubbles);

    // In Smart Auto-Batch mode (10s / 5s), clicking the green "ส่งข้อความ" button with text/image(s)
    // queues into the auto-batch countdown identically to pressing Enter (prevents Quick Reply + click Send
    // from firing early and burning LINE Push on the 2nd bubble).
    if (cfg.mode === 'auto' && hasCurrent) {
      const addingCount = pendingImgs.length + (text ? 1 : 0);
      if (queuedCount + addingCount < 5) {
        for (const imgObj of pendingImgs) {
          if (imgObj?.url) state.pendingQueuedBubbles.push({ text: '', mediaUrl: imgObj.url });
        }
        if (text) state.pendingQueuedBubbles.push({ text, mediaUrl: null });
        bundleTargetConvId = state.activeConversationId;
        els.replyInput.value = '';
        state.pendingImages = [];
        renderPendingImage();
        startOrResetBundleCountdown();
        renderPendingBundleBar();
        els.replyInput.focus();
        return;
      }
    }
    await flushPendingBundleNow({ includeComposer: true });
  });

  // Tags & Notes
  els.addTagForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tag = els.newTagInput.value.trim();
    if (!tag || !state.activeConversationId) return;
    const currentTags = state.activeConversation?.customer_tags || [];
    if (!currentTags.includes(tag)) {
      await updateActiveConvMeta({ tags: [...currentTags, tag] });
    }
    els.newTagInput.value = '';
  });

  // Edit customer display name inline
  const closeCustomerNameEditor = () => {
    els.editCustomerNameForm?.classList.add('hidden');
    els.infoCustomerNameView?.classList.remove('hidden');
  };
  if (els.editCustomerNameBtn) {
    els.editCustomerNameBtn.addEventListener('click', () => {
      if (!state.activeConversation) return;
      els.editCustomerNameForm.dataset.convId = state.activeConversation.id;
      els.editCustomerNameInput.value = state.activeConversation.customer_name || '';
      els.infoCustomerNameView.classList.add('hidden');
      els.editCustomerNameForm.classList.remove('hidden');
      els.editCustomerNameInput.focus();
      els.editCustomerNameInput.select();
    });
  }
  if (els.cancelCustomerNameBtn) {
    els.cancelCustomerNameBtn.addEventListener('click', closeCustomerNameEditor);
  }
  if (els.editCustomerNameInput) {
    els.editCustomerNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeCustomerNameEditor();
      }
    });
  }
  if (els.editCustomerNameForm) {
    els.editCustomerNameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const newName = els.editCustomerNameInput.value.trim();
      if (!newName) {
        showToast('กรุณาระบุชื่อลูกค้า');
        return;
      }
      await updateActiveConvMeta({ customerName: newName });
      closeCustomerNameEditor();
      showToast('บันทึกชื่อลูกค้าเรียบร้อย');
    });
  }

  els.saveNotesBtn.addEventListener('click', async () => {
    await updateActiveConvMeta({ notes: els.customerNotesInput.value });
    showToast('บันทึกโน้ตลูกค้าเรียบร้อย');
  });

  // CRM Profile inline form & 1-click Copy buttons
  els.crmProfileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeConversationId) return;
    if (els.saveCrmBtn) els.saveCrmBtn.disabled = true;
    try {
      await updateActiveConvMeta({
        customerTier: els.crmTierSelect?.value || 'normal',
        customerUsername: els.crmUsernameInput?.value.trim() || '',
        customerPhone: els.crmPhoneInput?.value.trim() || '',
        customerBank: els.crmBankInput?.value.trim() || '',
      });
      showToast('บันทึกข้อมูล CRM ลูกค้าเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`บันทึก CRM ไม่สำเร็จ: ${err.message}`);
    } finally {
      if (els.saveCrmBtn) els.saveCrmBtn.disabled = false;
    }
  });

  document.querySelectorAll('[data-copy-input]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = document.getElementById(btn.dataset.copyInput);
      const val = target?.value?.trim() || '';
      if (!val) {
        showToast('ยังไม่มีข้อมูลในช่องนี้');
        return;
      }
      try {
        await navigator.clipboard.writeText(val);
        showToast(`คัดลอกแล้ว: ${val}`);
      } catch {
        showToast(val);
      }
    });
  });

  // CRM Directory modal events
  els.openCrmBtn?.addEventListener('click', () => openCrmDirectory());
  document.querySelectorAll('#crmTierFilterPills .ch-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.crmFilterTier = btn.dataset.crmTier || 'all';
      document.querySelectorAll('#crmTierFilterPills .ch-filter-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      loadCrmDirectory();
    });
  });
  els.crmChannelFilterSelect?.addEventListener('change', () => {
    state.crmFilterChannel = els.crmChannelFilterSelect.value || 'all';
    loadCrmDirectory();
  });
  let crmSearchTimer = null;
  els.crmSearchInput?.addEventListener('input', () => {
    clearTimeout(crmSearchTimer);
    crmSearchTimer = setTimeout(() => {
      state.crmSearch = els.crmSearchInput.value;
      loadCrmDirectory();
    }, 220);
  });

  // Audit Log Viewer modal events
  els.openAuditLogBtn?.addEventListener('click', () => openAuditLogViewer());

  // Server Status Monitor & Auto-Pause Webhooks events
  els.openServerStatusBtn?.addEventListener('click', () => openServerStatusPage());
  els.srvRefreshBtn?.addEventListener('click', () => loadServerStatus({ nocache: true }));

  els.srvAutoPauseForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const enabled = Boolean(els.srvAutoPauseEnabled?.checked);
      const thresholdMin = Math.max(1, Math.min(30, Number(els.srvThresholdMinInput?.value || 3)));
      const onPrimaryDown = Boolean(els.srvOnPrimaryDown?.checked);
      await api('/api/server/auto-pause', {
        method: 'PATCH',
        body: JSON.stringify({ enabled, thresholdMin, onPrimaryDown }),
      });
      showToast(enabled ? `บันทึกเงื่อนไข Auto-Pause (${thresholdMin} นาที) เรียบร้อยแล้ว` : 'ปิดระบบ Auto-Pause Webhook แล้ว');
      await loadServerStatus({ nocache: false });
    } catch (err) {
      showToast(`บันทึกเงื่อนไขไม่สำเร็จ: ${err.message}`);
    }
  });

  els.srvPauseAllBtn?.addEventListener('click', async () => {
    if (!window.confirm('ยืนยันพักรับ Webhook ทุกร้านค้าในองค์กรชั่วคราวทันทีใช่หรือไม่?\n\n(แชทใหม่จะไม่ถูกดึงเข้า DmCare จนกว่าคุณจะกดเปิดรับกลับ)')) return;
    try {
      const res = await api('/api/server/webhooks/pause-all', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast(`⏸️ พักรับ Webhook เรียบร้อยแล้ว (${res.pausedCount} ร้านค้า)`);
      await loadServerStatus({ nocache: false });
    } catch (err) {
      showToast(`พัก Webhook ไม่สำเร็จ: ${err.message}`);
    }
  });

  els.srvResumeAllBtn?.addEventListener('click', async () => {
    if (!window.confirm('ยืนยันเปิดรับ Webhook ร้านค้ากลับมาทำงานปกติใช่หรือไม่?')) return;
    try {
      const res = await api('/api/server/webhooks/resume-all', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast(`▶️ เปิดรับ Webhook กลับเรียบร้อยแล้ว (${res.resumedCount} ร้านค้า)`);
      await loadServerStatus({ nocache: false });
    } catch (err) {
      showToast(`เปิดรับ Webhook ไม่สำเร็จ: ${err.message}`);
    }
  });

  // Enhanced Lightbox (Gallery Prev/Next + Arrow Keys + Zoom / Rotate / Copy / Download / Submit Slip)
  els.lightboxPrevBtn?.addEventListener('click', () => stepLightbox(-1));
  els.lightboxNextBtn?.addEventListener('click', () => stepLightbox(1));
  document.addEventListener('keydown', (e) => {
    if (!els.lightboxDialog?.open) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepLightbox(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepLightbox(1);
    }
  });
  els.lightboxZoomInBtn?.addEventListener('click', () => {
    state.lightboxZoom = Math.min(3.5, (state.lightboxZoom || 1) + 0.25);
    applyLightboxTransform();
  });
  els.lightboxZoomOutBtn?.addEventListener('click', () => {
    state.lightboxZoom = Math.max(0.5, (state.lightboxZoom || 1) - 0.25);
    applyLightboxTransform();
  });
  els.lightboxRotateBtn?.addEventListener('click', () => {
    state.lightboxRotate = ((state.lightboxRotate || 0) + 90) % 360;
    applyLightboxTransform();
  });
  els.lightboxResetBtn?.addEventListener('click', () => {
    state.lightboxZoom = 1;
    state.lightboxRotate = 0;
    applyLightboxTransform();
  });
  els.lightboxCopyBtn?.addEventListener('click', () => copyChatImageToClipboard(state.lightboxUrl));
  els.lightboxDownloadBtn?.addEventListener('click', () => downloadChatImage(state.lightboxUrl));
  els.lightboxSendSlipBtn?.addEventListener('click', () => openSubmitSlipDialog(state.lightboxUrl));
  els.lightboxStage?.addEventListener('wheel', (e) => {
    if (!els.lightboxDialog?.open) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    state.lightboxZoom = Math.max(0.5, Math.min(3.5, (state.lightboxZoom || 1) + delta));
    applyLightboxTransform();
  }, { passive: false });
  els.lightboxImg?.addEventListener('dblclick', () => {
    state.lightboxZoom = state.lightboxZoom > 1.1 ? 1 : 1.75;
    applyLightboxTransform();
  });

  // Slip Submit & Slip Verification Queue events
  els.openSlipQueueBtn?.addEventListener('click', () => openSlipQueueDialog());
  els.miniSlipQueueBtn?.addEventListener('click', () => openSlipQueueDialog());
  els.slipQueueRefreshBtn?.addEventListener('click', () => loadSlipQueue());
  els.submitSlipThumbBtn?.addEventListener('click', () => {
    if (state.submitSlipContext?.imageUrl) {
      openLightbox(state.submitSlipContext.imageUrl, { allowSubmitSlip: false });
    }
  });
  els.submitSlipForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ctx = state.submitSlipContext;
    if (!ctx?.imageUrl) return;
    if (els.submitSlipConfirmBtn) els.submitSlipConfirmBtn.disabled = true;
    try {
      const res = await api('/api/slip-checks', {
        method: 'POST',
        body: JSON.stringify({
          imageUrl: ctx.imageUrl,
          qrRaw: ctx.qrRaw || '',
          conversationId: ctx.conversationId,
          channelId: ctx.channelId,
          customerId: ctx.customerId,
          customerName: ctx.customerName,
          customerUsername: els.submitSlipUsernameInput?.value.trim() || '',
          claimedAmount: els.submitSlipAmountInput?.value.trim() || null,
          adminNote: els.submitSlipNoteInput?.value.trim() || '',
        }),
      });
      state.pendingSlipChecks = Number(res.pendingCount || 0);
      renderSlipQueueBadge();
      els.submitSlipDialog?.close();
      showToast('📌 ส่งสลิปเข้าคิวให้หัวหน้าตรวจสอบเรียบร้อยแล้ว!', {
        onClick: () => openSlipQueueDialog('pending'),
      });
    } catch (err) {
      showToast(`ส่งสลิปไม่สำเร็จ: ${err.message}`);
    } finally {
      if (els.submitSlipConfirmBtn) els.submitSlipConfirmBtn.disabled = false;
    }
  });
  document.querySelectorAll('#slipQueueFilterPills .team-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.slipQueueStatus = btn.dataset.slipStatus || 'pending';
      document.querySelectorAll('#slipQueueFilterPills .team-filter-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      loadSlipQueue();
    });
  });
  let slipSearchTimer = null;
  els.slipQueueSearchInput?.addEventListener('input', () => {
    clearTimeout(slipSearchTimer);
    slipSearchTimer = setTimeout(() => {
      state.slipQueueSearch = els.slipQueueSearchInput.value;
      loadSlipQueue();
    }, 220);
  });

  // Soi Dao Quick Check & Fulfillment Popup events
  els.openSoidaoBtn?.addEventListener('click', () => openSoidaoPopup());
  els.miniSoidaoBtn?.addEventListener('click', () => openSoidaoPopup());
  els.chatSoidaoBtn?.addEventListener('click', () => {
    let autoCode = '';
    for (let i = (state.activeMessages || []).length - 1; i >= 0; i -= 1) {
      const m = state.activeMessages[i];
      const codes = extractSoidaoCodes(m?.content_text || '');
      if (codes.length > 0) {
        autoCode = codes[0];
        break;
      }
    }
    openSoidaoPopup(autoCode || state.activeConversation?.customer_username || state.activeConversation?.customer_phone || '');
  });
  els.soidaoRefreshBtn?.addEventListener('click', () => {
    if (!state.soidaoEnabled) return;
    loadSoidaoSummary();
    if (state.soidaoTab === 'recon') {
      loadSoidaoReconciliation();
    } else if (state.soidaoTab === 'import') {
      loadSoidaoImportHistory();
    } else {
      loadSoidaoQueue();
      if (state.soidaoLastLookup) lookupSoidaoClaim(state.soidaoLastLookup);
    }
  });
  els.soidaoTabLookupBtn?.addEventListener('click', () => switchSoidaoTab('lookup'));
  els.soidaoTabReconBtn?.addEventListener('click', () => switchSoidaoTab('recon'));
  els.soidaoTabImportBtn?.addEventListener('click', () => switchSoidaoTab('import'));
  els.soidaoImportDropzone?.addEventListener('click', () => els.soidaoImportFileInput?.click());
  els.soidaoImportDropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.soidaoImportFileInput?.click();
    }
  });
  els.soidaoImportDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.soidaoImportDropzone.classList.add('drag-over');
  });
  els.soidaoImportDropzone?.addEventListener('dragleave', () => {
    els.soidaoImportDropzone.classList.remove('drag-over');
  });
  els.soidaoImportDropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    els.soidaoImportDropzone.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) handleSoidaoCsvFileSelected(e.dataTransfer.files);
  });
  els.soidaoImportFileInput?.addEventListener('change', (e) => {
    if (e.target.files?.length) handleSoidaoCsvFileSelected(e.target.files);
    e.target.value = '';
  });
  els.soidaoImportPreviewBtn?.addEventListener('click', () => previewSoidaoImport({ autoDetectDate: false }));
  els.soidaoImportHistoryRefreshBtn?.addEventListener('click', () => loadSoidaoImportHistory());
  els.soidaoImportResetBtn?.addEventListener('click', () => {
    state.soidaoImportFileName = '';
    state.soidaoImportFileBase64 = '';
    state.soidaoImportFiles = [];
    state.soidaoImportNeedsSecondFile = false;
    state.soidaoImportPreview = null;
    state.soidaoImportMismatch = null;
    state.soidaoImportOverrideConfirmed = false;
    if (els.soidaoImportFileInput) els.soidaoImportFileInput.value = '';
    if (els.soidaoImportRawText) els.soidaoImportRawText.value = '';
    if (els.soidaoImportNoteInput) els.soidaoImportNoteInput.value = '';
    if (els.soidaoImportDateInput) els.soidaoImportDateInput.value = getYesterdayBangkokYmd();
    if (els.soidaoImportDateHint) els.soidaoImportDateHint.textContent = 'ปกติจะเป็นวันที่เมื่อวาน (Day-1)';
    if (els.soidaoImportFileName) els.soidaoImportFileName.textContent = 'รองรับ CSV (APPG/4KG), Excel 1 ไฟล์ (APK) และเลือกพร้อมกัน 2 ไฟล์ ฝาก+ถอน (Apollo Gaming) • จับวันที่จริง & กันซ้ำ SHA-256 อัตโนมัติ';
    els.soidaoImportGuardBox?.classList.add('hidden');
    els.soidaoImportGuardBox?.replaceChildren();
    els.soidaoImportPreviewBox?.classList.add('hidden');
    els.soidaoImportPreviewBox?.replaceChildren();
  });
  els.soidaoSearchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = els.soidaoSearchInput?.value.trim() || '';
    if (!q) {
      showToast('กรุณากรอกรหัสเคลม เบอร์โทร หรือยูสเซอร์ลูกค้า');
      els.soidaoSearchInput?.focus();
      return;
    }
    lookupSoidaoClaim(q);
  });
  els.soidaoClearSearchBtn?.addEventListener('click', () => {
    state.soidaoLastLookup = '';
    if (els.soidaoSearchInput) els.soidaoSearchInput.value = '';
    els.soidaoClearSearchBtn?.classList.add('hidden');
    els.soidaoLookupResult?.classList.add('hidden');
    els.soidaoLookupResult?.replaceChildren();
    els.soidaoSearchInput?.focus();
  });
  document.querySelectorAll('#soidaoQueueFilterPills .team-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.soidaoQueueStatus = btn.dataset.soidaoStatus || 'PENDING';
      document.querySelectorAll('#soidaoQueueFilterPills .team-filter-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      loadSoidaoQueue();
    });
  });
  document.querySelectorAll('#auditCatFilterPills .ch-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.auditFilterCat = btn.dataset.auditCat || 'all';
      document.querySelectorAll('#auditCatFilterPills .ch-filter-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      loadAuditLogs();
    });
  });
  let auditSearchTimer = null;
  els.auditSearchInput?.addEventListener('input', () => {
    clearTimeout(auditSearchTimer);
    auditSearchTimer = setTimeout(() => {
      state.auditSearch = els.auditSearchInput.value;
      loadAuditLogs();
    }, 220);
  });

  // Manage Channels & Edit Live Tokens (Supervisor / Admin)
  els.openManageChannelsBtn.addEventListener('click', () => {
    els.editChannelForm.classList.add('hidden');
    state.editingChannelId = null;
    state.manageChFilterPlatform = 'all';
    state.manageChSearch = '';
    if (els.manageChSearchInput) els.manageChSearchInput.value = '';
    document.querySelectorAll('#manageChFilterPills .ch-filter-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.chPlatform === 'all');
    });
    renderManageChannelsList();
    openWorkspacePage(els.manageChannelsDialog, els.openManageChannelsBtn);
  });

  els.manageAddChannelBtn?.addEventListener('click', () => {
    els.openAddChannelBtn?.click();
  });

  document.querySelectorAll('#manageChFilterPills .ch-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.manageChFilterPlatform = btn.dataset.chPlatform || 'all';
      document.querySelectorAll('#manageChFilterPills .ch-filter-pill').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderManageChannelsList();
    });
  });

  els.manageChSearchInput?.addEventListener('input', () => {
    state.manageChSearch = els.manageChSearchInput.value;
    renderManageChannelsList();
  });

  // Team Board (Shift To-Do List & Announcements)
  if (els.openTeamBoardBtn) {
    els.openTeamBoardBtn.addEventListener('click', () => openTeamBoard());
  }
  els.teamTabTasksBtn?.addEventListener('click', () => switchTeamBoardTab('tasks'));
  els.teamTabAnnBtn?.addEventListener('click', () => switchTeamBoardTab('announcements'));
  document.querySelectorAll('.team-filter-pill[data-task-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.teamTaskFilter = btn.dataset.taskFilter;
      document.querySelectorAll('.team-filter-pill[data-task-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderTeamTasks();
    });
  });
  document.querySelectorAll('#taskAssignModePills .team-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => setTaskAssignMode(btn.dataset.assignMode));
  });
  els.taskAttachBtn?.addEventListener('click', () => els.taskAttachFileInput?.click());
  els.taskAttachFileInput?.addEventListener('change', async () => {
    await uploadBoardAttachmentFiles(els.taskAttachFileInput.files, 'task');
    els.taskAttachFileInput.value = '';
  });
  els.taskDescInput?.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items.filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
    if (imgFiles.length > 0) {
      e.preventDefault();
      await uploadBoardAttachmentFiles(imgFiles, 'task');
    }
  });
  els.annAttachBtn?.addEventListener('click', () => els.annAttachFileInput?.click());
  els.annAttachFileInput?.addEventListener('change', async () => {
    await uploadBoardAttachmentFiles(els.annAttachFileInput.files, 'ann');
    els.annAttachFileInput.value = '';
  });
  els.annBodyInput?.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items.filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
    if (imgFiles.length > 0) {
      e.preventDefault();
      await uploadBoardAttachmentFiles(imgFiles, 'ann');
    }
  });

  els.toggleNewTaskBtn?.addEventListener('click', () => {
    populateTeamTaskSelectors();
    setTaskAssignMode('all');
    els.newTaskForm.classList.toggle('hidden');
    if (!els.newTaskForm.classList.contains('hidden')) els.taskTitleInput.focus();
  });
  els.cancelNewTaskBtn?.addEventListener('click', () => {
    els.newTaskForm.reset();
    state.pendingTaskAttachments = [];
    renderPendingBoardAttachments('task');
    setTaskAssignMode('all');
    els.newTaskForm.classList.add('hidden');
  });
  els.newTaskForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    let assignedAgentIds = [];
    let assignedDepartment = null;
    if (state.taskAssignMode === 'people') {
      assignedAgentIds = Array.from(
        els.taskAssigneeCheckboxes?.querySelectorAll('input[type="checkbox"]:checked') || []
      ).map((cb) => cb.value);
      if (assignedAgentIds.length === 0) {
        showToast('กรุณาติ๊กเลือกพนักงานอย่างน้อย 1 คน (หรือสลับเป็น "ทุกคนในทีม")');
        return;
      }
    } else if (state.taskAssignMode === 'department') {
      assignedDepartment = els.taskDeptSelect?.value.trim() || '';
      if (!assignedDepartment) {
        showToast('กรุณาเลือกฝ่ายที่ต้องการมอบหมายงาน');
        els.taskDeptSelect?.focus();
        return;
      }
    }
    try {
      await api('/api/team-board/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: els.taskTitleInput.value.trim(),
          description: els.taskDescInput.value.trim(),
          assignedAgentIds,
          assignedDepartment,
          channelId: els.taskChannelSelect.value || null,
          priority: els.taskPrioritySelect.value || 'normal',
          dueAt: els.taskDueInput.value.trim() || null,
          attachments: state.pendingTaskAttachments,
        }),
      });
      els.newTaskForm.reset();
      state.pendingTaskAttachments = [];
      renderPendingBoardAttachments('task');
      setTaskAssignMode('all');
      els.newTaskForm.classList.add('hidden');
      await loadTeamBoard();
      showToast('แจกจ่ายงานให้ทีมเรียบร้อยแล้ว 📋');
    } catch (err) {
      showToast(`สร้างงานไม่สำเร็จ: ${err.message}`);
    }
  });

  els.toggleNewAnnBtn?.addEventListener('click', () => {
    populateTeamTaskSelectors();
    if (state.editingAnnouncementId) {
      resetAnnouncementForm(false);
      els.newAnnForm.classList.remove('hidden');
      els.annTitleInput.focus();
      return;
    }
    els.newAnnForm.classList.toggle('hidden');
    if (!els.newAnnForm.classList.contains('hidden')) els.annTitleInput.focus();
  });
  els.cancelNewAnnBtn?.addEventListener('click', () => {
    resetAnnouncementForm(true);
  });
  els.newAnnForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editingId = state.editingAnnouncementId;
    const payload = {
      title: els.annTitleInput.value.trim(),
      body: els.annBodyInput.value.trim(),
      priority: els.annPrioritySelect.value || 'normal',
      targetDepartment: els.annTargetDeptSelect?.value || null,
      isPinned: Boolean(els.annPinnedInput.checked),
      attachments: state.pendingAnnAttachments,
    };
    try {
      if (editingId) {
        await api(`/api/team-board/announcements/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        resetAnnouncementForm(true);
        await loadTeamBoard();
        showToast('บันทึกการแก้ไขประกาศเรียบร้อยแล้ว ✏️');
      } else {
        await api('/api/team-board/announcements', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        resetAnnouncementForm(true);
        await loadTeamBoard();
        showToast('เผยแพร่ประกาศถึงทีมเรียบร้อยแล้ว 📢');
      }
    } catch (err) {
      showToast(`${editingId ? 'แก้ไข' : 'โพสต์'}ประกาศไม่สำเร็จ: ${err.message}`);
    }
  });

  // Workspace Dashboard (Tier 0/1/2 Analytics & Staff KPI)
  const savedSla = localStorage.getItem('dmcare_sla_target');
  if (savedSla && els.dashSlaSelect) {
    els.dashSlaSelect.value = savedSla;
  }
  els.openDashboardBtn.addEventListener('click', async () => {
    openWorkspacePage(els.dashboardDialog, els.openDashboardBtn);
    await loadWorkspaceDashboard(els.dashRangeSelect.value || '30d');
  });
  els.dashRangeSelect.addEventListener('change', () => {
    const val = els.dashRangeSelect.value;
    syncDashRangeControlsUI(val);
    if (val !== 'custom') {
      loadWorkspaceDashboard(val);
    }
  });
  els.dashRangePills?.querySelectorAll('[data-dash-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.dashRange || '30d';
      syncDashRangeControlsUI(val);
      if (val === 'custom') {
        if (els.dashStartDate && !els.dashStartDate.value) els.dashStartDate.value = shiftYmd(getBangkokTodayYmd(), -6);
        if (els.dashEndDate && !els.dashEndDate.value) els.dashEndDate.value = getBangkokTodayYmd();
        els.dashStartDate?.focus();
      } else {
        loadWorkspaceDashboard(val);
      }
    });
  });
  els.dashSingleDate?.addEventListener('change', () => {
    if (els.dashSingleDate.value) loadWorkspaceDashboard('day');
  });
  els.dashPrevDayBtn?.addEventListener('click', () => {
    if (els.dashSingleDate) els.dashSingleDate.value = shiftYmd(els.dashSingleDate.value, -1);
    loadWorkspaceDashboard('day');
  });
  els.dashNextDayBtn?.addEventListener('click', () => {
    if (els.dashSingleDate) els.dashSingleDate.value = shiftYmd(els.dashSingleDate.value, 1);
    loadWorkspaceDashboard('day');
  });
  els.dashApplyDateBtn?.addEventListener('click', () => {
    loadWorkspaceDashboard('custom');
  });
  els.dashTrendModeTabs?.querySelectorAll('[data-trend-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dashTrendMode = btn.dataset.trendMode || 'messages';
      renderDashTrendChart(state.lastDashboardData?.dailyTrends || []);
    });
  });
  els.dashSlaSelect?.addEventListener('change', () => {
    localStorage.setItem('dmcare_sla_target', els.dashSlaSelect.value);
    loadWorkspaceDashboard(els.dashRangeSelect.value || '30d');
  });
  els.dashExportCsvBtn?.addEventListener('click', () => exportDashboardKpiCsv());

  // Super Admin SaaS Console & Workspace Switcher (Tier 1 Only)
  els.workspaceSwitcher.addEventListener('change', () => {
    if (els.workspaceSwitcher.value && els.workspaceSwitcher.value !== state.workspace?.id) {
      switchActiveWorkspace(els.workspaceSwitcher.value);
    }
  });
  els.openSaasAdminBtn.addEventListener('click', async () => {
    els.newWorkspaceForm.classList.add('hidden');
    els.editWorkspaceForm.classList.add('hidden');
    openWorkspacePage(els.saasAdminDialog, els.openSaasAdminBtn);
    await loadSaasAdminOverview();
  });
  els.toggleNewWsBtn.addEventListener('click', () => {
    els.editWorkspaceForm.classList.add('hidden');
    els.newWorkspaceForm.classList.toggle('hidden');
  });
  els.cancelNewWsBtn.addEventListener('click', () => els.newWorkspaceForm.classList.add('hidden'));
  els.cancelEditWsBtn.addEventListener('click', () => {
    els.editWorkspaceForm.classList.add('hidden');
    state.editingWorkspaceId = null;
  });
  els.wsPlanSelect.addEventListener('change', () => {
    const plan = els.wsPlanSelect.value;
    if (plan === 'starter') {
      els.wsMaxChannelsInput.value = '5';
      els.wsMaxAgentsInput.value = '5';
      els.wsAiEnabledCheck.checked = false;
    } else if (plan === 'pro') {
      els.wsMaxChannelsInput.value = '10';
      els.wsMaxAgentsInput.value = '15';
      els.wsAiEnabledCheck.checked = true;
    } else {
      els.wsMaxChannelsInput.value = '50';
      els.wsMaxAgentsInput.value = '50';
      els.wsAiEnabledCheck.checked = true;
    }
  });
  // Support Mode exit button -> return to DmCare Main
  els.exitSupportModeBtn.addEventListener('click', () => {
    switchActiveWorkspace('ws_default');
  });

  // Copyable 1-time credentials banner buttons
  els.copySaasCredsBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(els.saasCredsText.textContent);
      showToast('คัดลอกข้อมูลส่งให้ลูกค้าเรียบร้อยแล้ว');
    } catch {
      showToast('กรุณาเลือกข้อความเพื่อคัดลอก');
    }
  });
  els.dismissSaasCredsBtn.addEventListener('click', () => {
    els.saasCredsBanner.classList.add('hidden');
  });

  // Mandatory 1-Time Password Change Form
  els.forcePwLogoutBtn.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    showLoginScreen();
  });
  els.forcePwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.forcePwErrorBox.classList.add('hidden');
    if (els.forceNewPw.value !== els.forceConfirmPw.value) {
      els.forcePwErrorBox.textContent = 'รหัสผ่านใหม่ทั้ง 2 ช่องไม่ตรงกัน';
      els.forcePwErrorBox.classList.remove('hidden');
      return;
    }
    els.forcePwSubmitBtn.disabled = true;
    try {
      const res = await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: els.forceCurPw.value,
          newPassword: els.forceNewPw.value,
        }),
      });
      els.forcePwForm.reset();
      els.forcePwScreen.classList.add('hidden');
      const nextUser = res.user || { ...state.currentUser, must_change_password: false };
      if (nextUser.must_setup_2fa && !nextUser.totp_enabled) {
        showToast('ตั้งรหัสผ่านใหม่แล้ว — ขั้นตอนสุดท้าย: ตั้งค่า 2FA');
      } else {
        showToast('ตั้งรหัสผ่านส่วนตัวใหม่เรียบร้อยแล้ว ยินดีต้อนรับสู่ DmCare!');
      }
      await startAuthenticatedSession(nextUser);
    } catch (err) {
      els.forcePwErrorBox.textContent = err.message;
      els.forcePwErrorBox.classList.remove('hidden');
    } finally {
      els.forcePwSubmitBtn.disabled = false;
    }
  });

  // Mandatory First-Login 2FA Enrollment Form (Step 2 of 2)
  els.force2faLogoutBtn?.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    showLoginScreen();
  });
  els.force2faRefreshQrBtn?.addEventListener('click', () => loadForce2faQr());
  els.force2faCopySecretBtn?.addEventListener('click', async () => {
    const raw = (els.force2faSecretText?.dataset.rawSecret || els.force2faSecretText?.textContent || '').trim();
    if (!raw || raw === '-') return;
    try {
      await navigator.clipboard.writeText(raw);
      showToast('คัดลอกคีย์ 2FA เรียบร้อยแล้ว');
    } catch {
      showToast('กรุณาเลือกคีย์เพื่อคัดลอก');
    }
  });
  els.force2faForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.force2faErrorBox.classList.add('hidden');
    const code = String(els.force2faCodeInput.value || '').trim();
    if (!code) return;
    els.force2faSubmitBtn.disabled = true;
    try {
      const res = await api('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({
          setupToken: state.force2faSetupToken,
          code,
        }),
      });
      state.force2faCompletedUser = res.user || { ...state.currentUser, totp_enabled: true, must_setup_2fa: false };
      state.force2faRecoveryCodes = Array.isArray(res.recoveryCodes) ? res.recoveryCodes : [];
      els.force2faSetupStage.classList.add('hidden');
      els.force2faRecoveryGrid.replaceChildren(
        ...state.force2faRecoveryCodes.map((c) => {
          const item = document.createElement('code');
          item.className = 'totp-recovery-code mono';
          item.textContent = c;
          return item;
        })
      );
      els.force2faRecoveryStage.classList.remove('hidden');
      showToast('เปิดใช้งาน 2FA สำเร็จ! กรุณาบันทึกรหัสสำรองฉุกเฉินไว้ก่อนเข้าใช้งาน');
    } catch (err) {
      els.force2faErrorBox.textContent = err.message;
      els.force2faErrorBox.classList.remove('hidden');
    } finally {
      els.force2faSubmitBtn.disabled = false;
    }
  });
  els.force2faCopyRecoveryBtn?.addEventListener('click', async () => {
    const list = state.force2faRecoveryCodes || [];
    if (!list.length) return;
    try {
      await navigator.clipboard.writeText(list.join('\n'));
      showToast('คัดลอกรหัสสำรอง 8 ชุดเรียบร้อยแล้ว');
    } catch {
      showToast('กรุณาเลือกข้อความเพื่อคัดลอก');
    }
  });
  els.force2faFinishBtn?.addEventListener('click', async () => {
    const finalUser = state.force2faCompletedUser || { ...state.currentUser, totp_enabled: true, must_setup_2fa: false };
    state.force2faCompletedUser = null;
    state.force2faRecoveryCodes = [];
    state.force2faSetupToken = null;
    els.force2faScreen?.classList.add('hidden');
    await startAuthenticatedSession(finalUser);
  });

  els.newWorkspaceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const tempPw = els.wsOwnerPasswordInput.value;
      const res = await api('/api/admin/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          name: els.wsNameInput.value.trim(),
          planCode: els.wsPlanSelect.value,
          maxChannels: Number(els.wsMaxChannelsInput.value || 5),
          maxAgents: Number(els.wsMaxAgentsInput.value || 5),
          aiEnabled: els.wsAiEnabledCheck.checked,
          expiresAt: els.wsExpiresInput.value ? `${els.wsExpiresInput.value}T23:59:59.000Z` : null,
          contactNotes: els.wsContactNotesInput.value.trim(),
          ownerName: els.wsOwnerNameInput.value.trim(),
          ownerEmail: els.wsOwnerEmailInput.value.trim(),
          ownerPassword: tempPw,
          mustChangePassword: true,
        }),
      });
      els.newWorkspaceForm.reset();
      els.wsMaxChannelsInput.value = '5';
      els.wsMaxAgentsInput.value = '5';
      els.wsAiEnabledCheck.checked = false;
      els.newWorkspaceForm.classList.add('hidden');
      await loadSaasAdminOverview();
      showSaasCredentialsBanner({
        workspaceName: res.workspace.name,
        email: res.owner.email,
        tempPassword: res.tempPassword || tempPw,
        isReset: false,
      });
      showToast(`สร้างองค์กร "${res.workspace.name}" + ออกรหัสชั่วคราวเรียบร้อย!`);
    } catch (err) {
      showToast(`สร้างองค์กรไม่สำเร็จ: ${err.message}`);
    }
  });
  els.editWorkspaceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.editingWorkspaceId) return;
    try {
      await api(`/api/admin/workspaces/${state.editingWorkspaceId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: els.editWsName.value.trim(),
          ownerName: els.editWsOwnerName?.value.trim() || undefined,
          ownerEmail: els.editWsOwnerEmail?.value.trim() || undefined,
          planCode: els.editWsPlan.value,
          maxChannels: Number(els.editWsMaxChannels.value || 5),
          maxAgents: Number(els.editWsMaxAgents.value || 5),
          sessionTtlHours: Number(els.editWsSessionHours?.value || 15),
          aiEnabled: els.editWsAiEnabled.checked,
          require2faOnboarding: els.editWsRequire2fa ? els.editWsRequire2fa.checked : true,
          bundleEnterEnabled: els.editWsBundleMode ? els.editWsBundleMode.value !== 'off' : false,
          bundleDelaySec: els.editWsBundleMode
            ? (els.editWsBundleMode.value === 'auto_10' ? 10 : els.editWsBundleMode.value === 'auto_5' ? 5 : 0)
            : 0,
          expiresAt: els.editWsExpires.value ? `${els.editWsExpires.value}T23:59:59.000Z` : null,
          contactNotes: els.editWsContactNotes.value.trim(),
        }),
      });
      els.editWorkspaceForm.classList.add('hidden');
      const editedCurrent = state.editingWorkspaceId === state.workspace?.id;
      state.editingWorkspaceId = null;
      await loadSaasAdminOverview();
      if (editedCurrent) {
        const refreshed = state.workspaces.find((w) => w.id === state.workspace?.id);
        if (refreshed) {
          state.workspace = refreshed;
        }
      }
      renderWorkspaceHeader();
      showToast('บันทึกการตั้งค่าองค์กรเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`อัปเดตไม่สำเร็จ: ${err.message}`);
    }
  });
  els.cancelEditChannelBtn.addEventListener('click', () => {
    els.editChannelForm.classList.add('hidden');
    state.editingChannelId = null;
  });
  els.editChannelForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.editingChannelId) return;
    const payload = {
      name: els.editChName.value.trim(),
      externalChannelId: els.editChExternalId.value.trim(),
      themeColor: els.editChThemeColor ? (els.editChThemeColor.value.trim() || null) : undefined,
    };
    if (els.editChAccessToken.value.trim()) {
      payload.accessToken = els.editChAccessToken.value.trim();
    }
    if (els.editChSecret.value.trim()) {
      payload.channelSecret = els.editChSecret.value.trim();
    }
    try {
      await api(`/api/channels/${state.editingChannelId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      els.editChannelForm.classList.add('hidden');
      state.editingChannelId = null;
      const refreshed = await api('/api/channels');
      state.channels = refreshed.channels;
      renderChannels();
      renderManageChannelsList();
      renderConversations();
      if (state.activeConversation) {
        const updatedCh = state.channels.find((c) => c.id === state.activeConversation.channel_id);
        if (updatedCh) {
          state.activeConversation.channel_theme_color = updatedCh.theme_color || null;
          state.activeConversation.channel_name = updatedCh.name;
          renderActiveChat(state.activeConversation);
        }
      }
      showToast('บันทึกการตั้งค่าร้านค้าเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`บันทึกไม่สำเร็จ: ${err.message}`);
    }
  });

  // Dialog openers/closers
  document.getElementById('openSimulatorBtn').addEventListener('click', () => els.simulatorDialog.showModal());
  document.getElementById('openAddChannelBtn').addEventListener('click', () => {
    renderShopColorPicker(els.newChColorPalette, els.newChThemeColor, '');
    els.addChannelDialog.showModal();
  });
  els.openAddQuickReplyBtn.addEventListener('click', () => openQuickReplyEditor(null));
  els.openManageQuickReplyBtn.addEventListener('click', () => {
    renderManageQuickRepliesList();
    els.manageQuickRepliesDialog.showModal();
  });
  els.qrManageScopeSelect.addEventListener('change', renderManageQuickRepliesList);
  els.qrManageAddNewBtn.addEventListener('click', () => openQuickReplyEditor(null));
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeDialog);
      if (!target) return;
      if (target.classList.contains('page-view-panel')) {
        closeAllWorkspacePages();
      } else {
        target.close();
      }
    });
  });

  // Quick Reply modal live preview + image attach/paste
  els.qrContentInput.addEventListener('input', updateQrModalLivePreview);
  els.qrAttachImageBtn.addEventListener('click', () => els.qrImageFileInput.click());
  els.qrImageFileInput.addEventListener('change', async () => {
    const file = els.qrImageFileInput.files?.[0];
    els.qrImageFileInput.value = '';
    if (file) await handleQrModalImageFile(file);
  });
  els.qrRemoveImageBtn.addEventListener('click', () => {
    state.qrModalImage = null;
    updateQrModalLivePreview();
  });
  els.qrContentInput.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (imgItem) {
      e.preventDefault();
      const file = imgItem.getAsFile();
      if (file) await handleQrModalImageFile(file);
    }
  });

  // Add / Edit Quick Reply submit
  els.addQuickReplyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const contentText = els.qrContentInput.value.trim();
    const mediaUrl = state.qrModalImage?.url || null;
    const extraBubbles = (state.qrModalExtraBubbles || [])
      .map((b) => ({ text: String(b.text || '').trim(), mediaUrl: b.mediaUrl || null }))
      .filter((b) => b.text || b.mediaUrl);
    const lineQuickReplies = parseQuickButtonsText(els.qrQuickButtonsInput?.value || '');
    if (!contentText && !mediaUrl && extraBubbles.length === 0) {
      showToast('กรุณาใส่ข้อความตอบกลับหรือแนบรูปภาพอย่างน้อย 1 อย่าง');
      return;
    }

    const isEditing = Boolean(state.editingQrId);
    const url = isEditing ? `/api/quick-replies/${state.editingQrId}` : '/api/quick-replies';
    const method = isEditing ? 'PATCH' : 'POST';

    try {
      await api(url, {
        method,
        body: JSON.stringify({
          channelId: els.qrChannelSelect.value || null,
          shortcut: els.qrShortcutInput.value.trim(),
          title: els.qrTitleInput.value.trim(),
          contentText,
          mediaUrl,
          extraBubbles,
          lineQuickReplies,
        }),
      });
      els.addQuickReplyForm.reset();
      state.qrModalImage = null;
      state.qrModalExtraBubbles = [];
      state.editingQrId = null;
      renderQrModalExtraBubbles();
      renderQrModalQuickButtonsPreview();
      updateQrModalLivePreview();
      els.addQuickReplyDialog.close();
      showToast(isEditing ? 'แก้ไขข้อความตอบด่วนเรียบร้อย' : 'บันทึกข้อความตอบด่วนเรียบร้อย');
    } catch (err) {
      showToast(`บันทึกไม่สำเร็จ: ${err.message}`);
    }
  });

  // Campaign & Voucher Manager (.xls Import / Export)
  els.openCampaignsBtn.addEventListener('click', async () => {
    renderCampaignSelectors();
    openWorkspacePage(els.campaignsDialog, els.openCampaignsBtn);
    if (els.campManageSelect.value) {
      await loadCampaignVouchers(els.campManageSelect.value);
    }
  });

  els.campManageSelect.addEventListener('change', () => {
    loadCampaignVouchers(els.campManageSelect.value);
  });

  els.toggleNewCampBtn.addEventListener('click', () => {
    els.newCampaignForm.classList.toggle('hidden');
  });
  els.cancelNewCampBtn.addEventListener('click', () => {
    els.newCampaignForm.classList.add('hidden');
  });

  els.newCampaignForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: els.newCampName.value.trim(),
          minConfidence: Number(els.newCampMinConf.value || 90),
          requiredRules: els.newCampRules.value.trim(),
          replyTemplate: els.newCampTemplate.value.trim(),
        }),
      });
      els.newCampaignForm.reset();
      els.newCampMinConf.value = '90';
      els.newCampaignForm.classList.add('hidden');
      const boot = await api('/api/campaigns');
      state.campaigns = boot.campaigns;
      renderCampaignSelectors();
      els.campManageSelect.value = res.campaign.id;
      await loadCampaignVouchers(res.campaign.id);
      showToast('สร้างกิจกรรมใหม่เรียบร้อยแล้ว');
    } catch (err) {
      showToast(`สร้างกิจกรรมไม่สำเร็จ: ${err.message}`);
    }
  });

  els.uploadXlsBtn.addEventListener('click', () => els.xlsFileInput.click());
  els.xlsFileInput.addEventListener('change', async () => {
    const file = els.xlsFileInput.files?.[0];
    els.xlsFileInput.value = '';
    const campId = els.campManageSelect.value;
    if (!file || !campId) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const base64 = String(dataUrl).split(',')[1] || '';
      const res = await api(`/api/campaigns/${campId}/vouchers/import`, {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, fileBase64: base64 }),
      });
      await loadCampaignVouchers(campId);
      showToast(`นำเข้าไฟล์ ${file.name} สำเร็จ: เพิ่ม ${res.inserted} โค้ด (ซ้ำ ${res.skipped})`);
    } catch (err) {
      showToast(`นำเข้าไฟล์ไม่สำเร็จ: ${err.message}`);
    }
  });

  els.importPastedCodesBtn.addEventListener('click', async () => {
    const campId = els.campManageSelect.value;
    const raw = els.pasteCodesInput.value.trim();
    if (!campId || !raw) return;
    const normalized = raw.replace(/[,;\s]+/g, '\n');
    try {
      const res = await api(`/api/campaigns/${campId}/vouchers/import`, {
        method: 'POST',
        body: JSON.stringify({ filename: 'pasted.csv', rawText: normalized }),
      });
      els.pasteCodesInput.value = '';
      await loadCampaignVouchers(campId);
      showToast(`เพิ่มโค้ดสำเร็จ ${res.inserted} โค้ด (ซ้ำ ${res.skipped})`);
    } catch (err) {
      showToast(`เพิ่มโค้ดไม่สำเร็จ: ${err.message}`);
    }
  });

  // Right Panel: Run AI Evidence Verification on selected multi-image bundle
  els.verifyCampaignSelect.addEventListener('change', renderAiVerdict);
  els.runAiVerifyBtn.addEventListener('click', async () => {
    if (!state.activeConversationId) return;
    const campaignId = els.verifyCampaignSelect.value;
    const imageUrls = Array.from(state.selectedEvidenceUrls);
    if (!campaignId || imageUrls.length === 0) return;

    try {
      els.runAiVerifyBtn.disabled = true;
      els.runAiVerifyBtn.textContent = '⏳ AI กำลังวิเคราะห์รูปหลักฐาน...';
      const res = await api(`/api/conversations/${state.activeConversationId}/verify-evidence`, {
        method: 'POST',
        body: JSON.stringify({
          campaignId,
          imageUrls,
          mockScenario: els.mockAiScenarioSelect.value || 'auto',
        }),
      });
      await loadConversationSubmissions(state.activeConversationId);
      const v = res.submission.ai_verdict;
      showToast(
        v === 'pass'
          ? `AI ตรวจผ่าน ${res.submission.ai_confidence}% — กดปุ่มอนุมัติเพื่อแจกโค้ดได้เลย!`
          : v === 'fraud'
            ? `เตือน Fraud! ${res.submission.ai_summary}`
            : `ความมั่นใจ ${res.submission.ai_confidence}% (ต่ำกว่าเกณฑ์ 90%)`
      );
    } catch (err) {
      showToast(`ตรวจหลักฐานไม่สำเร็จ: ${err.message}`);
    } finally {
      els.runAiVerifyBtn.textContent = '🔍 ให้ AI ตรวจหลักฐาน (เกณฑ์ ≥ 90%)';
      renderEvidencePicker();
    }
  });

  els.runManualFallbackBtn.addEventListener('click', async () => {
    if (!state.activeConversationId) return;
    const campaignId = els.verifyCampaignSelect.value;
    const imageUrls = Array.from(state.selectedEvidenceUrls);
    if (!campaignId || imageUrls.length === 0) return;

    try {
      els.runManualFallbackBtn.disabled = true;
      els.runManualFallbackBtn.textContent = '⏳ กำลังตรวจรูปซ้ำ (SHA-256)...';
      const res = await api(`/api/conversations/${state.activeConversationId}/verify-evidence`, {
        method: 'POST',
        body: JSON.stringify({ campaignId, imageUrls, manualFallback: true }),
      });
      await loadConversationSubmissions(state.activeConversationId);
      if (res.submission.ai_verdict === 'fraud') {
        showToast(`เตือน Fraud! ${res.submission.ai_summary}`);
      } else {
        showToast('ตรวจรูปซ้ำผ่านแล้ว — Supervisor กดปุ่ม "อนุมัติแจกโค้ด (Manual Override)" ได้เลย');
      }
    } catch (err) {
      showToast(`ตรวจแบบ Manual ไม่สำเร็จ: ${err.message}`);
    } finally {
      els.runManualFallbackBtn.textContent = '🛡 ตรวจเองโดย Supervisor (ไม่ใช้ AI)';
      renderEvidencePicker();
    }
  });

  // Simulator multi-image evidence helpers
  els.simPickImagesBtn.addEventListener('click', () => els.simImageFilesInput.click());
  els.simImageFilesInput.addEventListener('change', async () => {
    const files = Array.from(els.simImageFilesInput.files || []);
    els.simImageFilesInput.value = '';
    for (const f of files) {
      try {
        const dataUrl = await fileToDataUrl(f);
        const up = await api('/api/uploads', { method: 'POST', body: JSON.stringify({ dataUrl }) });
        state.simImageUrls.push(up.url);
      } catch (err) {
        showToast(`อัปโหลดรูปจำลองไม่สำเร็จ: ${err.message}`);
      }
    }
    renderSimImagePreviews();
  });
  els.simGen2ProofsBtn.addEventListener('click', async () => {
    try {
      els.simGen2ProofsBtn.disabled = true;
      const img1 = await generateAndUploadMockProof('1. กดไลก์เพจแล้ว ✅', 'Status: Liked & Following Page', '#dcfce7');
      const img2 = await generateAndUploadMockProof('2. แชร์เปิดสาธารณะ 🌐', 'Privacy: Public (Globe Icon)', '#dbeafe');
      state.simImageUrls.push(img1, img2);
      renderSimImagePreviews();
      showToast('แนบรูปหลักฐานจำลอง 2 รูปแล้ว พร้อมยิง Webhook');
    } catch (err) {
      showToast(`สร้างรูปจำลองไม่สำเร็จ: ${err.message}`);
    } finally {
      els.simGen2ProofsBtn.disabled = false;
    }
  });
  els.simClearImagesBtn.addEventListener('click', () => {
    state.simImageUrls = [];
    renderSimImagePreviews();
  });

  // Simulator submit
  els.simulatorForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/simulator/inbound', {
        method: 'POST',
        body: JSON.stringify({
          channelId: els.simChannelSelect.value,
          customerName: els.simCustomerName.value.trim(),
          externalUserId: els.simExternalUserId.value.trim() || undefined,
          text: els.simMessageText.value.trim(),
          mediaUrls: state.simImageUrls,
        }),
      });
      state.simImageUrls = [];
      renderSimImagePreviews();
      els.simulatorDialog.close();
      const firstConv = res.results?.[0]?.conversation;
      if (firstConv && firstConv.id !== state.activeConversationId) {
        showToast(
          `ยิงจำลองสำเร็จ: ข้อความใหม่ [${firstConv.platform === 'line' ? 'LINE' : 'FB'} ${firstConv.shop_code}]`,
          {
            platform: firstConv.platform,
            onClick: () => selectConversation(firstConv.id),
          }
        );
      } else {
        showToast('ยิง Webhook จำลองสำเร็จ!');
      }
    } catch (err) {
      showToast(`เกิดข้อผิดพลาด: ${err.message}`);
    }
  });

  // Add Channel submit
  els.addChannelForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/channels', {
        method: 'POST',
        body: JSON.stringify({
          platform: document.getElementById('newChPlatform').value,
          shopCode: document.getElementById('newChCode').value.trim(),
          name: document.getElementById('newChName').value.trim(),
          externalChannelId: document.getElementById('newChExternalId').value.trim(),
          accessToken: document.getElementById('newChAccessToken').value.trim() || undefined,
          channelSecret: document.getElementById('newChSecret').value.trim() || undefined,
          themeColor: els.newChThemeColor ? (els.newChThemeColor.value.trim() || null) : null,
        }),
      });
      els.addChannelForm.reset();
      els.addChannelDialog.close();
      showToast('เพิ่มร้านค้าใหม่เรียบร้อยแล้ว');
    } catch (err) {
      showToast(`เพิ่มร้านค้าไม่สำเร็จ: ${err.message}`);
    }
  });

  // Clear presence cleanly when tab unloads
  window.addEventListener('beforeunload', () => {
    if (state.activeConversationId && navigator.sendBeacon) {
      navigator.sendBeacon(
        '/api/presence',
        new Blob([JSON.stringify({ clientId: state.clientId, conversationId: null })], { type: 'application/json' })
      );
    }
  });

  // Refresh SLA timers every 30s so wait duration stays live
  setInterval(() => {
    renderConversations();
  }, 30_000);

  // Presence heartbeat every 20s so open-chat viewer status never expires (server TTL = 45s)
  setInterval(() => {
    if (state.currentUser && state.activeConversationId && !document.hidden) {
      reportPresence({
        conversationId: state.activeConversationId,
        isTyping: lastPresenceSent.isTyping && document.activeElement === els.replyInput,
        force: true,
      });
    }
  }, 20_000);
}

let sessionExpiryTimer = null;

function scheduleSessionExpiry(expiresAtIso) {
  clearTimeout(sessionExpiryTimer);
  sessionExpiryTimer = null;
  if (!expiresAtIso) return;
  const remainingMs = Date.parse(expiresAtIso) - Date.now();
  if (!Number.isFinite(remainingMs)) return;
  if (remainingMs <= 0) {
    showLoginScreen('เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่');
    return;
  }
  // Safe cap for JS 32-bit timer max (~24.8 days)
  if (remainingMs <= 2_147_483_647) {
    sessionExpiryTimer = setTimeout(() => {
      api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      showLoginScreen('เซสชันหมดอายุแล้ว (ครบกำหนดเวลา) กรุณาเข้าสู่ระบบใหม่');
    }, remainingMs);
  }
}

function showLoginScreen(errorMsg = '') {
  clearTimeout(sessionExpiryTimer);
  sessionExpiryTimer = null;
  disconnectSse();
  lastPresenceSent = { conversationId: null, isTyping: false, at: 0 };
  state.currentUser = null;
  state.activeConversationId = null;
  state.activeConversation = null;
  state.activeMessages = [];
  state.conversations = [];
  closeAllWorkspacePages({ skipSync: true });
  els.appShell.classList.add('hidden');
  els.forcePwScreen.classList.add('hidden');
  els.force2faScreen?.classList.add('hidden');
  els.loginScreen.classList.remove('hidden');
  document.title = BASE_TITLE;
  if (errorMsg) {
    els.loginErrorBox.textContent = errorMsg;
    els.loginErrorBox.classList.remove('hidden');
  } else {
    els.loginErrorBox.classList.add('hidden');
  }
}

function showForcePasswordScreen(user) {
  disconnectSse();
  state.currentUser = user;
  els.loginScreen.classList.add('hidden');
  els.force2faScreen?.classList.add('hidden');
  els.appShell.classList.add('hidden');
  els.forcePwErrorBox.classList.add('hidden');
  els.forcePwForm.reset();
  const needs2faNext = Boolean(user?.must_setup_2fa && !user?.totp_enabled);
  els.forcePwSteps?.classList.toggle('hidden', !needs2faNext);
  els.forcePwSubmitBtn.textContent = needs2faNext
    ? 'บันทึกรหัสผ่าน & ไปตั้งค่า 2FA →'
    : 'บันทึกรหัสผ่านใหม่ & เข้าสู่ระบบ';
  els.forcePwSubtitle.textContent = needs2faNext
    ? `บัญชี ${user.email} เข้าใช้งานครั้งแรก กรุณาตั้งรหัสผ่านส่วนตัวใหม่ก่อน และตั้งค่า 2FA ในขั้นตอนถัดไป`
    : `บัญชี ${user.email} ใช้รหัสผ่านชั่วคราวแบบใช้ครั้งเดียว กรุณาตั้งรหัสผ่านส่วนตัวใหม่ก่อนเข้าใช้งาน`;
  els.forcePwScreen.classList.remove('hidden');
}

async function loadForce2faQr() {
  if (!els.force2faQrWrap) return;
  els.force2faQrWrap.textContent = 'กำลังสร้าง QR Code...';
  els.force2faErrorBox?.classList.add('hidden');
  try {
    const res = await api('/api/auth/2fa/setup', { method: 'POST' });
    state.force2faSetupToken = res.setupToken;
    els.force2faQrWrap.innerHTML = res.qrSvg || '';
    if (els.force2faSecretText) {
      els.force2faSecretText.textContent = res.formattedSecret || res.secret || '-';
      els.force2faSecretText.dataset.rawSecret = res.secret || '';
    }
  } catch (err) {
    els.force2faQrWrap.textContent = 'สร้าง QR ไม่สำเร็จ';
    if (els.force2faErrorBox) {
      els.force2faErrorBox.textContent = err.message;
      els.force2faErrorBox.classList.remove('hidden');
    }
  }
}

function showForce2faScreen(user) {
  disconnectSse();
  state.currentUser = user;
  state.force2faSetupToken = null;
  state.force2faCompletedUser = null;
  state.force2faRecoveryCodes = [];
  els.loginScreen.classList.add('hidden');
  els.forcePwScreen.classList.add('hidden');
  els.appShell.classList.add('hidden');
  els.force2faErrorBox?.classList.add('hidden');
  els.force2faForm?.reset();
  els.force2faSetupStage?.classList.remove('hidden');
  els.force2faRecoveryStage?.classList.add('hidden');
  if (els.force2faSubtitle) {
    els.force2faSubtitle.textContent = `บัญชี ${user.email} ต้องเปิดใช้งาน 2FA ด้วย Google Authenticator หรือ Authy ก่อนเข้าใช้งานระบบ`;
  }
  els.force2faScreen?.classList.remove('hidden');
  loadForce2faQr();
}

async function refreshSessionBootstrap() {
  const boot = await api('/api/bootstrap');
  scheduleSessionExpiry(boot.sessionExpiresAt);
  if (boot.user) {
    state.currentUser = boot.user;
    state.currentAgentId = boot.user.id;
  }
  state.workspace = boot.workspace || state.workspace;
  state.workspaces = boot.workspaces || state.workspaces;
  state.channels = boot.channels || state.channels;
  state.agents = boot.agents || state.agents;
  state.roles = boot.roles || state.roles;
  state.departments = boot.departments || state.departments;
  state.soidaoEnabled = Boolean(boot.soidaoEnabled);
  state.soidaoBaseUrl = boot.soidaoBaseUrl || '';
  state.soidaoSites = Array.isArray(boot.soidaoSites) ? boot.soidaoSites : [];
  state.soidaoCanImport = Boolean(boot.soidaoCanImport);
  state.soidaoCanVoid = Boolean(boot.soidaoCanVoid);
  renderCurrentUserCard();
  renderChannels();
  renderAgents();
  syncSoidaoSiteHeaderUI();
  if (els.soidaoDialog?.open) {
    if (state.soidaoTab === 'import' && !state.soidaoCanImport) {
      switchSoidaoTab('lookup');
    } else {
      loadSoidaoSummary().catch(() => {});
      if (state.soidaoTab === 'lookup') {
        loadSoidaoQueue().catch(() => {});
      }
    }
  }
}

async function startAuthenticatedSession(user) {
  if (user?.must_change_password) {
    showForcePasswordScreen(user);
    return;
  }
  if (user?.must_setup_2fa && !user?.totp_enabled) {
    showForce2faScreen(user);
    return;
  }
  state.currentUser = user;
  state.currentAgentId = user.id;
  state.filter.platform = 'all';
  state.filter.channelId = 'all';
  state.filter.box = 'unreplied';
  state.activeConversationId = null;
  state.activeConversation = null;
  state.activeMessages = [];

  els.loginScreen.classList.add('hidden');
  els.forcePwScreen.classList.add('hidden');
  els.force2faScreen?.classList.add('hidden');
  els.appShell.classList.remove('hidden');

  const boot = await api('/api/bootstrap');
  scheduleSessionExpiry(boot.sessionExpiresAt);
  state.currentUser = boot.user || user;
  state.currentAgentId = state.currentUser.id;
  state.customShopColors = loadUserCustomShopColors();
  state.workspace = boot.workspace || null;
  state.workspaces = boot.workspaces || [];
  state.brandName = boot.brandName || 'DmCare';
  state.serverLabel = boot.serverLabel || 'primary';
  state.isProduction = Boolean(boot.isProduction);
  state.dbEngine = boot.dbEngine || 'sqlite';
  state.storageProvider = boot.storageProvider || 'local-disk';
  state.channels = boot.channels;
  state.agents = boot.agents;
  state.roles = boot.roles || [];
  state.departments = boot.departments || [];
  state.quickReplies = boot.quickReplies;
  state.customStickers = boot.customStickers || [];
  state.campaigns = boot.campaigns || [];
  state.teamAnnouncements = boot.teamAnnouncements || [];
  state.teamTasks = boot.teamTasks || [];
  state.geminiEnabled = Boolean(boot.geminiEnabled);
  state.soidaoEnabled = Boolean(boot.soidaoEnabled);
  state.soidaoBaseUrl = boot.soidaoBaseUrl || '';
  state.soidaoSites = Array.isArray(boot.soidaoSites) ? boot.soidaoSites : [];
  state.soidaoCanImport = Boolean(boot.soidaoCanImport);
  state.soidaoCanVoid = Boolean(boot.soidaoCanVoid);
  if (!state.soidaoActiveSiteId && state.soidaoSites.length > 0) {
    state.soidaoActiveSiteId = state.soidaoSites[0].id;
  }
  state.pendingSlipChecks = Number(boot.pendingSlipChecks || 0);
  state.liveDeliveryEnabled = Boolean(boot.liveDeliveryEnabled);
  state.publicBaseUrl = boot.publicBaseUrl || '';
  state.presence = boot.presence || {};

  applyEnvironmentMode();
  renderCurrentUserCard();
  syncTopNavActive();
  renderChannels();
  renderAgents();
  renderQuickReplies();
  renderCampaignSelectors();
  renderTeamBoardBadges();
  renderSlipQueueBadge();
  updateServerStatusNavIndicator();
  renderActiveChat(null);
  await loadConversations();

  connectSse();
}

async function init() {
  updateSoundButtonUI();
  bindEvents();
  const me = await api('/api/auth/me');
  state.isProduction = Boolean(me.isProduction);
  state.brandName = me.brandName || 'DmCare';
  applyEnvironmentMode();
  if (me.authenticated && me.user) {
    await startAuthenticatedSession(me.user);
  } else {
    showLoginScreen();
  }
}

init().catch((err) => {
  console.error(err);
  showToast(`โหลดระบบไม่สำเร็จ: ${err.message}`);
});
