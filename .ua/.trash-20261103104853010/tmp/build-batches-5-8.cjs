const fs = require('node:fs');
const path = require('node:path');
const root = process.cwd();
const ua = path.join(root, '.ua');
const batches = JSON.parse(fs.readFileSync(path.join(ua, 'intermediate/batches.json'), 'utf8')).batches;
const semantics = {
  'verification-unit-picker.tsx': 'Lists eligible physical units and lets staff select units for inspection.',
  'verify-units-dialog.tsx': 'Collects inspection outcomes for selected physical units and submits the verification operation.',
  'operation-dialog.tsx': 'Adapts shared operation dialog controls for a lost-item workflow.',
  'workflow-dialogs.tsx': 'Provides dialogs for proposing and deciding lost-item settlements and recording recovered units.',
  'page.tsx': null,
  'unit-picker.tsx': 'Lets Housekeeping staff select physical units for a maintenance handover.',
  'workflow-dialog.tsx': 'Collects maintenance work, result, timing, location, and photo evidence for a unit operation.',
  'route.ts': null,
  'field-error.tsx': 'Renders an accessible field-level validation message.',
  'item-name-disclosure.tsx': 'Shows the full item name when a compact label needs disclosure.',
  'pagination-chevron.tsx': 'Renders a directional chevron for pagination controls.',
  'workspace-control-icon.tsx': 'Provides the shared icon used by workspace controls.',
  'workspace-operation-dialog.tsx': 'Renders reusable workspace operation dialogs with labeled fields and validation feedback.',
  'borrowable-units.ts': 'Parses the server response containing eligible units that can be borrowed.',
  'borrowing-loss-report.ts': 'Validates and normalizes borrowing-loss report and decision responses.',
  'borrowing-upload.ts': 'Builds and confirms the client request used to issue borrowed units and photo evidence.',
  'guest-checkout.ts': 'Parses and confirms a guest checkout response.',
  'inventory-form-validation.ts': 'Normalizes inventory form errors and validates common inventory form values.',
  'item-deactivation-actions.ts': 'Builds and parses requests for item deactivation actions.',
  'item-deactivation-view.ts': 'Parses the item deactivation request view returned by the server.',
  'item-filter-options.ts': 'Parses item-list filters and pagination options.',
  'item-unit-history-view.ts': 'Parses physical-unit history and formats event titles, values, details, and changes for display.',
  'loss-workflow.ts': 'Prepares lost-item workflow requests, money and time values, confirmations, and failure messages.',
  'maintenance-workflow.ts': 'Prepares maintenance completion requests and maps maintenance status and time values.',
  'return-upload.ts': 'Builds return requests, confirms returned units, and parses outstanding borrowing data.',
  'stock-upload.ts': 'Validates uploaded stock photos and prepares item-unit photo upload requests.',
  'unit-display-name.ts': 'Normalizes and chooses a physical unit’s display name.',
  'unit-handover.ts': 'Parses the unit handover response used to place an item with Engineering or a vendor.',
  'unit-maintenance-view.ts': 'Parses maintenance handover and receipt responses and checks attached photos belong to the unit.',
  'unit-state-labels.ts': 'Defines presentation labels for physical condition, readiness, and custody states.',
  'unit-verification.ts': 'Checks unit verification eligibility and parses verification request and response data.',
  'use-inventory-form.ts': 'Provides shared React state and validation behavior for inventory operation forms.',
  'use-photo-selection.ts': 'Appends selected photos and exposes reusable photo-selection state to forms.',
  'complete-maintenance.ts': 'Validates maintenance completion data and records the completed maintenance transaction.',
  'unit-maintenance-input.ts': 'Defines validation for unit maintenance handover and completion requests.',
  'unit-maintenance.ts': 'Implements transactional handover, maintenance, receipt, replay, and history queries for physical units.',
  'list-items-input.ts': 'Defines and parses filters for listing active and inactive item types.',
  'list-items.ts': 'Queries and shapes a paginated list of item types and derived physical stock totals.',
  'maintenance-candidates.ts': 'Finds physical units eligible to enter a maintenance handover.',
  'photo-storage-audit.ts': 'Checks stored photo files and finds unreferenced or invalid assets for housekeeping storage.',
  'retire-unit-input.ts': 'Validates retirement input and the photo evidence supplied for retiring a physical unit.',
  'retire-unit.ts': 'Records physical-unit retirement with validated evidence and an audit event.',
  'serialized-prisma-pg.ts': 'Serializes Prisma PostgreSQL adapter operations to keep database access ordered.',
  'transaction.ts': 'Provides a rollback-wrapped transaction helper for integration tests.',
  'auth.test.ts': 'Exercises authentication setup and session behavior against the test database.',
  'borrowing-schema.test.ts': 'Verifies borrowing, return, and related schema constraints in integration tests.',
  'db.test.ts': 'Verifies database connectivity and test database behavior.',
  'foundation.test.ts': 'Checks the foundational database schema, reference data, and initial constraints.',
  'guest-visit-schema.test.ts': 'Verifies guest visit schema constraints and stay registration data.',
  'item-catalog.test.ts': 'Tests item catalog API behavior, normalized names, descriptions, and catalog photos.',
  'item-deactivation-schema.test.ts': 'Checks the item deactivation request schema and its decision history.',
  'item-units-api.test.ts': 'Exercises physical-unit API behavior, stock creation, details, and state changes.',
  'items-api.test.ts': 'Exercises item type creation, edits, filtering, and API validation.',
  'photo-storage-audit-cli.test.ts': 'Verifies the photo storage audit command and its reported file findings.',
  'seed.test.ts': 'Checks development reference-data seeding and its repeatability.',
  'env.test.ts': 'Checks required environment variables and validation behavior.',
  'item-deactivation-page.test.ts': 'Verifies the item deactivation request page and its displayed state.',
  'item-name-conflict.test.ts': 'Checks normalized duplicate item-name detection.',
  'item-unit-input.test.ts': 'Validates optional physical-unit name, serial, and notes inputs.',
  'photo-storage-audit.test.ts': 'Tests detection of missing, invalid, and unreferenced photo files.',
  'retire-unit-input.test.ts': 'Validates physical-unit retirement request fields and evidence.',
  'serialized-prisma-pg.test.ts': 'Checks that database adapter operations are serialized in order.',
  'unit-photo.test.ts': 'Validates physical-unit photo upload and persistence behavior.',
  'account-form.tsx': 'Creates and edits user accounts, assigns operational roles, and resets credentials through the administration form.',
  'error.tsx': 'Renders the route-specific error state with a recovery action and workspace heading.',
  'loading.tsx': 'Renders a route-specific loading state while workspace data is prepared.',
  'dashboard-overview.tsx': 'Presents operational inventory and borrowing summaries on the Housekeeping dashboard.',
  'dashboard/page.tsx': 'Loads the dashboard summary for an authorized workspace user.',
  'workspace-navigation.tsx': 'Builds the workspace navigation from the user’s authorized destinations.',
  'workspace-shell.tsx': 'Provides the shared authenticated workspace frame, navigation, and page content region.'
};
const functionSemantics = {
  VerificationUnitPicker:'Builds the selectable physical-unit list for an item verification task.',
  VerifyUnitsDialog:'Coordinates unit selection, condition entry, validation, and submission for a verification round.',
  LossOperationDialog:'Composes the reusable operation dialog with lost-item fields and actions.',
  text:'Reads a named text field from submitted form data.',
  receiptTime:'Formats a recorded receipt timestamp for the loss workflow.',
  photos:'Reads photo identifiers submitted with the operation.',
  condition:'Reads and validates a physical-condition value from form data.',
  ConditionField:'Renders a condition selector with error and fixed-value states.',
  ReceiptFields:'Renders the receipt-time and evidence fields for a recovery operation.',
  ReplacementFields:'Renders replacement details required by the selected settlement method.',
  ProposeSettlementDialog:'Submits a proposed replacement or compensation settlement for a loss report.',
  DecideSettlementDialog:'Lets an authorized supervisor approve or reject a proposed loss settlement.',
  RecoverLossDialog:'Records recovery of a missing unit, its condition, location, evidence, and loss resolution.',
  MaintenanceDetailPage:'Loads and renders a maintenance handover with its unit history and available completion actions.',
  MaintenanceUnitPicker:'Loads eligible units and allows staff to choose a unit for maintenance.',
  MaintenanceActionDialog:'Collects and submits a maintenance receipt or completion action for a physical unit.',
  GET:'Returns the requested unit-maintenance handover with authorization and not-found handling.',
  POST:'Validates and records the requested unit-maintenance completion operation.',
  FieldError:'Displays a field validation message associated with its input.',
  ItemNameDisclosure:'Displays an item name in the requested heading level with a disclosure affordance.',
  PaginationChevron:'Renders the previous or next pagination direction icon.',
  WorkspaceControlIcon:'Selects and renders the icon used by a workspace control.',
  WorkspaceInput:'Renders a labeled text or date input used by workspace operation dialogs.',
  WorkspaceNotes:'Renders a labeled notes field and its validation feedback.',
  WorkspaceOperationDialog:'Provides a common dialog shell for workspace operations and form submission.',
  parseBorrowableUnits:'Parses and validates the borrowable-unit list and pagination metadata.',
  confirmedLossReport:'Extracts a confirmed loss-report payload from the server response.',
  confirmedLossDecision:'Extracts the outcome of a loss-report decision response.',
  prepareBorrowingUpload:'Combines a borrowing request with attached evidence for submission.',
  confirmedBorrowing:'Parses a successful borrowing response and its issued-unit details.',
  confirmedGuestCheckout:'Parses a successful guest checkout response.',
  inventoryFieldError:'Maps a field name to its displayed inventory form error.',
  validateInventoryForm:'Validates common inventory form fields and returns field-level errors.',
  deactivationMutation:'Selects the request or decision mutation for an item deactivation action.',
  confirmedDeactivationAction:'Parses the successful item deactivation action response.',
  confirmedDeactivationRequest:'Parses the item deactivation request and its actor and reason.',
  parseItemFilterOptions:'Parses item filters and clamps requested pagination to supported values.',
  parseUnitRegistrationPhotos:'Parses initial registration photo evidence for a unit.',
  parseUnitHistory:'Parses paginated unit history entries and their unit identity.',
  historyEventTitle:'Maps an audit action to the title shown in unit history.',
  detailValue:'Reads a normalized value from an audit event detail object.',
  formattedHistoryValue:'Formats an audit detail value for readable unit history.',
  historyEventDetails:'Builds display details for a physical-unit history event.',
  historyChanges:'Builds field-by-field before and after values for an audit event.',
  normalizeMoney:'Normalizes a submitted compensation amount.',
  wibInput:'Converts a local WIB date-time value to the form representation.',
  wibToIso:'Converts a WIB time value into an ISO timestamp.',
  prepareLossAttempt:'Prepares a loss-operation payload with selected photo evidence.',
  confirmedLossSave:'Parses a successful loss operation response and its updated report.',
  lossFailure:'Builds a displayable loss workflow failure from an API response.',
  maintenanceStatus:'Maps maintenance completion and inspection results to the displayed status.',
  confirmedMaintenanceCompletion:'Parses a successful maintenance completion response.',
  prepareMaintenanceAttempt:'Prepares a maintenance operation with its attached photos.',
  maintenanceFailure:'Builds a displayable maintenance failure from an API response.',
  maintenanceLocalInput:'Formats a date for local maintenance form input.',
  maintenanceIsoTime:'Converts a local maintenance time value to ISO format.',
  prepareReturnUpload:'Combines a return request with the return photo evidence.',
  confirmedReturn:'Parses a successful return response and the returned-unit summary.',
  parseOutstandingBorrowings:'Parses paginated open borrowing obligations for a guest visit.',
  stockPhotoError:'Finds invalid or missing photos in a stock registration selection.',
  prepareStockUpload:'Prepares a stock creation payload for request submission.',
  prepareUnitPhotoUpload:'Validates and prepares selected photos for a physical unit.',
  unitDisplayName:'Chooses the preferred display label for a physical unit.',
  normalizeUnitName:'Trims and normalizes an optional physical-unit name.',
  confirmedUnitHandover:'Parses a successful handover response for a physical unit.',
  photosBelongToUnit:'Checks that submitted maintenance photos belong to the target unit.',
  maintenanceHandoverId:'Extracts a handover identifier from maintenance response data.',
  parseUnitMaintenance:'Parses the maintenance handover and related unit details.',
  confirmedUnitReceipt:'Parses a successful unit receipt response.',
  canVerifyUnit:'Determines whether the unit state permits verification.',
  parseVerificationUnits:'Parses the selected physical units and verification request data.',
  confirmedUnitVerification:'Parses the result of a completed verification round.',
  useInventoryForm:'Provides reusable form state, submission, and validation handling for inventory operations.',
  appendPhotoSelection:'Appends new photo selections to the existing selection without replacing prior files.',
  usePhotoSelection:'Provides React state and handlers for selecting, removing, and clearing photos.',
  readMaintenanceCompletion:'Validates the maintenance completion request body.',
  completeMaintenance:'Records maintenance completion and associated unit-state transitions transactionally.',
  eventView:'Builds the maintenance handover and receipt view from stored event records.',
  findReceipt:'Finds the recorded receipt associated with a maintenance handover.',
  findReplay:'Detects an already completed maintenance operation for idempotent request replay.',
  handoverUnit:'Creates the handover event and custody transition for a physical unit.',
  receiveMaintainedUnit:'Records the unit received back from an external maintenance location.',
  recordMaintenance:'Executes the maintenance workflow, event recording, idempotency, and unit-state updates.',
  getUnitMaintenance:'Loads paginated maintenance history and handover details for a unit.',
  listItems:'Lists filtered item types with computed physical-unit counts.',
  listMaintenanceCandidates:'Finds currently eligible units that staff can hand over for maintenance.',
  checkFile:'Validates one stored photo file against its database reference and storage rules.',
  findUnreferencedFiles:'Finds photo files on disk that have no database reference.',
  auditPhotoFiles:'Audits stored photo paths and reports missing, invalid, and unreferenced files.',
  retirementPhotoIds:'Parses the submitted photo identifiers for physical-unit retirement.',
  retirementView:'Builds the unit retirement result returned by the server.',
  retireUnit:'Retires a physical unit and records required audit and photo evidence.',
  SerializedPrismaPg:'Wraps PostgreSQL adapter operations so requests run through a serialized queue.',
  withRollback:'Runs a test operation inside a transaction that always rolls back.',
  fixture:'Creates test records needed by the associated integration cases.',
  returnFixture:'Creates a guest borrowing and return fixture for integration coverage.',
  createFixture:'Creates database records used by the corresponding integration tests.',
  getUnits:'Fetches unit records from the item-units API during integration tests.',
  createItem:'Creates an item type through the API for integration tests.',
  postItem:'Posts an item type payload and returns the API response.',
  createEditableItem:'Creates an item fixture used for item update tests.',
  patchItem:'Patches an item type through the API for integration tests.',
  runAudit:'Runs the photo-storage audit command as a child process in a test.',
  result:'Builds the expected response object for page tests.',
  reference:'Builds a photo reference for storage-audit tests.',
  encodedImage:'Creates encoded image data for photo validation tests.',
  response:'Builds a server response used by unit-handover tests.',
  handover:'Creates a maintenance handover fixture for view tests.',
  receipt:'Creates a maintenance receipt fixture for view tests.',
  unit:'Creates a physical-unit fixture for verification tests.',
  AccountForm:'Renders account creation and access-management controls with form validation and result feedback.',
  AdministrationError:'Shows the account administration route error and a retry action.',
  AdministrationLoading:'Shows a loading placeholder for account administration data.',
  Pagination:'Renders previous/next controls for the accounts list.',
  AdministrationPage:'Loads account records and renders role administration for an authorized operator.',
  Count:'Renders one dashboard count with its accessible label.',
  StatusGroup:'Groups dashboard totals by operational status.',
  DashboardOverview:'Renders inventory, borrowing, maintenance, and loss summaries for the dashboard.',
  DashboardError:'Shows a dashboard error message and retry action.',
  DashboardLoading:'Shows a dashboard loading placeholder.',
  DashboardPage:'Loads the authorized user’s dashboard summary.',
  BorrowingDetailError:'Shows an error state for an individual borrowing record.',
  BorrowingDetailLoading:'Shows a loading state for borrowing details.',
  GuestDetailError:'Shows a guest visit detail error state.',
  GuestDetailLoading:'Shows a guest visit detail loading state.',
  GuestNotFound:'Shows the not-found state for a guest visit.',
  RouteError:'Shows a route error state with a recovery action.',
  Loading:'Shows the route loading state while data is prepared.',
  ItemReactivationsPage:'Loads item reactivation history and renders the item’s reactivation records.',
  DeactivationError:'Shows an error state for item deactivation requests.',
  DeactivationLoading:'Shows a loading state for item deactivation requests.',
  InventoryError:'Shows an inventory route error with a retry action.',
  InventoryLoading:'Shows inventory loading feedback while data is fetched.',
  WorkspaceLayout:'Requires an active user before rendering the authenticated workspace layout.',
  NewMaintenancePage:'Loads eligible physical units and renders the new maintenance handover flow.',
  WorkspaceNavigation:'Renders navigation links available to the current workspace user.',
  WorkspaceShell:'Renders the authenticated workspace navigation and content shell.'
};
const prettify = (text) => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\[(.*?)\]/g, '$1').replace(/\//g, ' ');
function subject(p){
  const base=path.basename(p).replace(/\.(tsx?|js|jsx)$/, '').replace(/\.test$/, '');
  const map={
    'verification-unit-picker':'unit verification selection','verify-units-dialog':'unit verification workflow','operation-dialog':'lost-item operation UI','workflow-dialogs':'loss settlement and recovery UI','unit-picker':'maintenance unit selection','workflow-dialog':'maintenance operation UI','route':'API route','field-error':'form validation UI','item-name-disclosure':'item-name display UI','pagination-chevron':'pagination UI','workspace-control-icon':'workspace controls','workspace-operation-dialog':'workspace operation UI','borrowable-units':'borrowable unit parsing','borrowing-loss-report':'borrowing-loss response parsing','borrowing-upload':'borrowing request uploads','guest-checkout':'guest checkout response parsing','inventory-form-validation':'inventory form validation','item-deactivation-actions':'item deactivation actions','item-deactivation-view':'item deactivation response parsing','item-filter-options':'item list filters','item-unit-history-view':'physical-unit history display','loss-workflow':'loss operation request handling','maintenance-workflow':'maintenance request handling','return-upload':'unit return uploads','stock-upload':'stock photo uploads','unit-display-name':'physical-unit display labels','unit-handover':'unit handover response parsing','unit-maintenance-view':'maintenance response parsing','unit-state-labels':'unit status labels','unit-verification':'unit verification parsing','use-inventory-form':'inventory form state','use-photo-selection':'photo selection state','complete-maintenance':'maintenance completion','unit-maintenance-input':'maintenance request validation','unit-maintenance':'unit maintenance transactions','list-items-input':'item listing input validation','list-items':'item listing query','maintenance-candidates':'maintenance eligibility query','photo-storage-audit':'photo storage audit','retire-unit-input':'unit retirement input validation','retire-unit':'unit retirement operation','serialized-prisma-pg':'serialized PostgreSQL adapter','transaction':'test transaction helper','account-form':'account administration form','dashboard-overview':'operational dashboard summary','workspace-navigation':'workspace navigation','workspace-shell':'authenticated workspace shell','loading':'route loading feedback','error':'route error feedback','not-found':'route not-found feedback'
  };
  if(map[base]) return map[base];
  const stem=prettify(base);
  if(/\.test/.test(p)) return `${stem} integration tests`;
  if(p.includes('/tests/unit/')) return `${stem} unit tests`;
  if(p.includes('/tests/integration/')) return `${stem} integration tests`;
  if(p.includes('/app/api/')) return `${stem} API endpoint`;
  if(p.includes('/app/')) return `${stem} workspace page and interaction`;
  if(p.includes('/components/')) return `${stem} shared UI component`;
  if(p.includes('/server/')) return `${stem} server-side operation`;
  return `${stem} project helper`;
}
function fileSummary(p){
  const base=path.basename(p);
  const pageSummaries={
    'src/app/(workspace)/maintenance/[handoverId]/page.tsx':'Loads and renders one maintenance handover, its unit history, and authorized actions for completing or receiving the unit.',
    'src/app/(workspace)/administration/page.tsx':'Loads user accounts and renders account creation, access management, password reset, and audit context for authorized administrators.',
    'src/app/(workspace)/dashboard/page.tsx':'Loads the operational dashboard summary for the current authorized workspace user.',
    'src/app/(workspace)/inventory/[itemId]/reactivations/page.tsx':'Loads and displays the reactivation history for an inactive item type.',
    'src/app/(workspace)/maintenance/new/page.tsx':'Loads eligible units and renders the form for starting a maintenance handover.'
  };
  if(pageSummaries[p]) return pageSummaries[p];
  if(semantics[base]) return semantics[base];
  if(p.includes('/tests/')) return semantics[base] || `Tests ${subject(p)} behavior and edge cases.`;
  if(p.includes('/app/api/')) return semantics[base] || `Implements the ${subject(p)} with server-side authorization, input validation, and domain handling.`;
  if(p.includes('/app/')) return semantics[base] || `Renders the ${subject(p)} using server-loaded data and shared workspace controls.`;
  if(p.includes('/components/')) return semantics[base] || `Provides a shared ${subject(p)} used by workspace screens.`;
  if(p.includes('/server/')) return semantics[base] || `Implements server-side ${subject(p)} behavior for the Housekeeping application.`;
  if(p.includes('/lib/')) return semantics[base] || `Provides ${subject(p)} for Housekeeping inventory workflows.`;
  return semantics[base] || `Provides ${subject(p)} for the Housekeeping application.`;
}
function tagsFor(p, isSymbol=false){
  const feature = p.includes('maintenance') ? 'maintenance' : p.includes('verification') || p.includes('verify') ? 'unit-verification' : p.includes('loss') ? 'lost-assets' : p.includes('borrow') ? 'borrowing' : p.includes('return') ? 'returns' : p.includes('item') ? 'items' : p.includes('unit') ? 'physical-units' : p.includes('account') || p.includes('administration') ? 'account-administration' : p.includes('dashboard') ? 'dashboard' : p.includes('photo') ? 'photo-storage' : 'workspace';
  const type = p.includes('/tests/') ? 'test' : p.includes('/app/api/') ? 'api-handler' : p.includes('/app/') || p.includes('/components/') ? 'component' : p.includes('/server/') ? 'service' : 'utility';
  const tags = isSymbol ? [feature, type === 'component' ? 'ui-logic' : 'domain-logic', 'typescript'] : [type, feature, 'typescript'];
  return [...new Set(tags)].slice(0,5);
}
function complexity(lines){ return lines < 50 ? 'simple' : lines <= 200 ? 'moderate' : 'complex'; }
function functionSummary(name,p){
  if(functionSemantics[name]) return functionSemantics[name];
  const role=subject(p);
  if(name==='GET') return `Handles a read request for ${role} and returns the authorized resource.`;
  if(name==='POST') return `Handles a create or operation request for ${role} after server-side validation.`;
  if(name==='PATCH') return `Applies a validated update to ${role}.`;
  if(name==='DELETE') return `Applies a validated removal or cancellation for ${role}.`;
  return `Implements ${prettify(name)} behavior for ${role}.`;
}
for(const index of [5,6,7,8]){
  const batch=batches.find(x=>x.batchIndex===index);
  const ext=JSON.parse(fs.readFileSync(path.join(ua,`tmp/ua-file-extract-results-${index}.json`),'utf8'));
  const nodes=[]; const edges=[]; const testFiles=new Set();
  for(const f of ext.results){
    const p=f.path; const isTest=p.includes('/tests/');
    if(isTest) testFiles.add(p);
    nodes.push({id:`file:${p}`,type:'file',name:path.basename(p),filePath:p,summary:fileSummary(p),tags:tagsFor(p),complexity:complexity(f.nonEmptyLines)});
    const exported=new Set((f.exports||[]).map(x=>x.name));
    for(const fn of f.functions||[]){
      const lines=fn.endLine-fn.startLine+1;
      if(!exported.has(fn.name)&&lines<10) continue;
      const id=`function:${p}:${fn.name}`;
      nodes.push({id,type:'function',name:fn.name,filePath:p,lineRange:[fn.startLine,fn.endLine],summary:functionSummary(fn.name,p),tags:tagsFor(p,true),complexity:complexity(lines)});
      edges.push({source:`file:${p}`,target:id,type:'contains',direction:'forward',weight:1.0});
      if(exported.has(fn.name)) edges.push({source:`file:${p}`,target:id,type:'exports',direction:'forward',weight:0.8});
    }
    for(const cl of f.classes||[]){
      const lines=cl.endLine-cl.startLine+1;
      if(!exported.has(cl.name)&&(!cl.methods||cl.methods.length<2)&&lines<20) continue;
      const id=`class:${p}:${cl.name}`;
      nodes.push({id,type:'class',name:cl.name,filePath:p,lineRange:[cl.startLine,cl.endLine],summary:functionSummary(cl.name,p),tags:tagsFor(p,true),complexity:complexity(lines)});
      edges.push({source:`file:${p}`,target:id,type:'contains',direction:'forward',weight:1.0});
      if(exported.has(cl.name)) edges.push({source:`file:${p}`,target:id,type:'exports',direction:'forward',weight:0.8});
    }
    for(const target of batch.batchImportData[p]||[]) edges.push({source:`file:${p}`,target:`file:${target}`,type:'imports',direction:'forward',weight:0.7});
  }
  for(const testPath of testFiles){
    for(const target of batch.batchImportData[testPath]||[]){
      if(target.includes('/tests/')) continue;
      edges.push({source:`file:${target}`,target:`file:${testPath}`,type:'tested_by',direction:'forward',weight:0.5});
    }
  }
  const nodeCount=nodes.length, edgeCount=edges.length;
  const parts=Math.ceil(Math.max(nodeCount/60,edgeCount/120));
  const sortedFiles=[...batch.files].map(x=>x.path).sort();
  const chunkSize=Math.ceil(sortedFiles.length/parts);
  for(let k=0;k<parts;k++){
    const selected=new Set(sortedFiles.slice(k*chunkSize,(k+1)*chunkSize));
    const partNodes=nodes.filter(n=>selected.has(n.filePath));
    const ids=new Set(partNodes.map(n=>n.id));
    const partEdges=edges.filter(e=>[...ids].some(id=>id===e.source));
    const out=path.join(ua,'intermediate',parts===1?`batch-${index}.json`:`batch-${index}-part-${k+1}.json`);
    fs.writeFileSync(out,JSON.stringify({nodes:partNodes,edges:partEdges},null,2));
  }
  console.log(`batch-${index}: ${nodeCount} nodes, ${edgeCount} edges, ${parts} part(s); import edges=${edges.filter(e=>e.type==='imports').length}`);
}
