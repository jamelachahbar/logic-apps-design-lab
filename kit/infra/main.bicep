// Logic Apps Standard design lab
targetScope = 'resourceGroup'

@description('Short prefix, lowercase letters/digits, max 8 chars')
@maxLength(8)
param prefix string = 'lalab'
param location string = resourceGroup().location
@allowed([ 'WS1', 'WS2', 'WS3' ])
param planSku string = 'WS1'
@description('Run history retention in days for stateful workflows (H4 test)')
@minValue(7)
@maxValue(365)
param retentionDays int = 90
@description('Keep workflow run timeout fixed while testing history retention.')
@minValue(1)
@maxValue(90)
param flowRunTimeoutDays int = 90
@description('Keep one worker for controlled comparisons; change deliberately for scale tests.')
@minValue(1)
@maxValue(5)
param maxWorkers int = 1
@description('Optional Entra object ID that runs send-eventhub.ps1; granted Azure Event Hubs Data Sender on sec-telemetry.')
param operatorPrincipalId string = ''
@allowed([ 'User', 'ServicePrincipal', 'Group' ])
param operatorPrincipalType string = 'User'

var suffix = uniqueString(resourceGroup().id)
var saName = toLower(take('${prefix}st${suffix}', 24))
var laName = '${prefix}-la-${suffix}'

resource law 'Microsoft.OperationalInsights/workspaces@2022-10-01' = {
  name: '${prefix}-law-${suffix}'
  location: location
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource appi 'Microsoft.Insights/components@2020-02-02' = {
  name: '${prefix}-appi-${suffix}'
  location: location
  kind: 'web'
  properties: { Application_Type: 'web', WorkspaceResourceId: law.id }
}

resource sa 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: saName
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: { minimumTlsVersion: 'TLS1_2', allowBlobPublicAccess: false, supportsHttpsTrafficOnly: true, allowSharedKeyAccess: true, publicNetworkAccess: 'Enabled' }
}

resource blobSvc 'Microsoft.Storage/storageAccounts/blobServices@2023-01-01' existing = { parent: sa, name: 'default' }
resource tableSvc 'Microsoft.Storage/storageAccounts/tableServices@2023-01-01' existing = { parent: sa, name: 'default' }
resource queueSvc 'Microsoft.Storage/storageAccounts/queueServices@2023-01-01' existing = { parent: sa, name: 'default' }
resource fileSvc 'Microsoft.Storage/storageAccounts/fileServices@2023-01-01' existing = { parent: sa, name: 'default' }
resource contentShare 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-01-01' = {
  parent: fileSvc
  name: toLower(laName)
  properties: { shareQuota: 5 }
}

var storageLogs = [
  { category: 'StorageRead', enabled: true }
  { category: 'StorageWrite', enabled: true }
  { category: 'StorageDelete', enabled: true }
]
var storageMetrics = [ { category: 'Transaction', enabled: true } ]

resource diagBlob 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-law'
  scope: blobSvc
  properties: { workspaceId: law.id, logAnalyticsDestinationType: 'Dedicated', logs: storageLogs, metrics: storageMetrics }
}
resource diagTable 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-law'
  scope: tableSvc
  properties: { workspaceId: law.id, logAnalyticsDestinationType: 'Dedicated', logs: storageLogs, metrics: storageMetrics }
}
resource diagQueue 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-law'
  scope: queueSvc
  properties: { workspaceId: law.id, logAnalyticsDestinationType: 'Dedicated', logs: storageLogs, metrics: storageMetrics }
}
resource diagFile 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-law'
  scope: fileSvc
  properties: { workspaceId: law.id, logAnalyticsDestinationType: 'Dedicated', logs: storageLogs, metrics: storageMetrics }
}

resource ehns 'Microsoft.EventHub/namespaces@2022-10-01-preview' = {
  name: '${prefix}-ehns-${suffix}'
  location: location
  sku: { name: 'Standard', tier: 'Standard', capacity: 1 }
  // Entra ID only: workflows use the app's managed identity; send-eventhub.ps1 uses the operator's token.
  properties: { disableLocalAuth: true, publicNetworkAccess: 'Enabled' }
}
resource eh 'Microsoft.EventHub/namespaces/eventhubs@2022-10-01-preview' = {
  parent: ehns
  name: 'sec-telemetry'
  properties: { partitionCount: 4, messageRetentionInDays: 1 }
}
resource cgSplit 'Microsoft.EventHub/namespaces/eventhubs/consumergroups@2022-10-01-preview' = {
  parent: eh
  name: 'la-spliton'
}
resource cgBatch 'Microsoft.EventHub/namespaces/eventhubs/consumergroups@2022-10-01-preview' = {
  parent: eh
  name: 'la-batch'
}
// Producer module output. No Logic App consumes it, so storage metrics only reflect the sending workflow.
resource ehProducer 'Microsoft.EventHub/namespaces/eventhubs@2022-10-01-preview' = {
  parent: ehns
  name: 'producer-out'
  properties: { partitionCount: 4, messageRetentionInDays: 1 }
}
var ehDataReceiverRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'a638d3c7-ab3a-418d-83e6-5f17a39d4fde')
var ehDataSenderRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '2b629674-e913-4c01-ae53-ef4638d8f975')

resource plan 'Microsoft.Web/serverfarms@2023-01-01' = {
  name: '${prefix}-asp-${suffix}'
  location: location
  sku: { name: planSku, tier: 'WorkflowStandard', capacity: 1 }
  kind: 'elastic'
  properties: { maximumElasticWorkerCount: maxWorkers }
}

var saConn = 'DefaultEndpointsProtocol=https;AccountName=${sa.name};AccountKey=${sa.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'

resource la 'Microsoft.Web/sites@2023-01-01' = {
  name: laName
  location: location
  kind: 'functionapp,workflowapp'
  identity: { type: 'SystemAssigned' }
  dependsOn: [ contentShare ]
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      netFrameworkVersion: 'v8.0'
      alwaysOn: true
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      minimumElasticInstanceCount: 1
      functionAppScaleLimit: maxWorkers
      functionsRuntimeScaleMonitoringEnabled: true
      appSettings: [
        { name: 'APP_KIND', value: 'workflowApp' }
        { name: 'FUNCTIONS_EXTENSION_VERSION', value: '~4' }
        { name: 'FUNCTIONS_WORKER_RUNTIME', value: 'dotnet' }
        { name: 'WEBSITE_NODE_DEFAULT_VERSION', value: '~22' }
        { name: 'AzureFunctionsJobHost__extensionBundle__id', value: 'Microsoft.Azure.Functions.ExtensionBundle.Workflows' }
        { name: 'AzureFunctionsJobHost__extensionBundle__version', value: '[1.*, 2.0.0)' }
        { name: 'AzureWebJobsStorage', value: saConn }
        { name: 'WEBSITE_CONTENTAZUREFILECONNECTIONSTRING', value: saConn }
        { name: 'WEBSITE_CONTENTSHARE', value: toLower(laName) }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: appi.properties.ConnectionString }
        { name: 'Workflows.RuntimeConfiguration.RetentionInDays', value: string(retentionDays) }
        { name: 'AzureFunctionsJobHost__extensions__workflow__Settings__Runtime.Backend.FlowRunTimeout', value: '${flowRunTimeoutDays}.00:00:00' }
        { name: 'Workflows.wf-eventhub-spliton.FlowState', value: 'Disabled' }
        { name: 'Workflows.wf-eventhub-batch.FlowState', value: 'Disabled' }
        { name: 'eventHub_name', value: eh.name }
        { name: 'eventHub_fullyQualifiedNamespace', value: '${ehns.name}.servicebus.windows.net' }
        { name: 'eventHubProducer_name', value: ehProducer.name }
      ]
    }
  }
}
// Least privilege per hub: receivers listen on sec-telemetry only; producers send to producer-out only.
resource laReceiveTelemetry 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(eh.id, la.id, ehDataReceiverRoleId)
  scope: eh
  properties: { roleDefinitionId: ehDataReceiverRoleId, principalId: la.identity.principalId, principalType: 'ServicePrincipal' }
}
resource laSendProducer 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(ehProducer.id, la.id, ehDataSenderRoleId)
  scope: ehProducer
  properties: { roleDefinitionId: ehDataSenderRoleId, principalId: la.identity.principalId, principalType: 'ServicePrincipal' }
}
resource operatorSendTelemetry 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(operatorPrincipalId)) {
  name: guid(eh.id, operatorPrincipalId, ehDataSenderRoleId)
  scope: eh
  properties: { roleDefinitionId: ehDataSenderRoleId, principalId: operatorPrincipalId, principalType: operatorPrincipalType }
}
resource diagWorkflow 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'workflow-to-law'
  scope: la
  properties: {
    workspaceId: law.id
    logAnalyticsDestinationType: 'Dedicated'
    logs: [ { category: 'WorkflowRuntime', enabled: true } ]
  }
}

output subscriptionId string = subscription().subscriptionId
output resourceGroup string = resourceGroup().name
output logicAppName string = la.name
output logicAppId string = la.id
output storageAccountName string = sa.name
output storageAccountId string = sa.id
output logAnalyticsWorkspaceId string = law.properties.customerId
output eventHubNamespace string = ehns.name
output eventHubName string = eh.name
output eventHubNamespaceId string = ehns.id
output producerEventHubName string = ehProducer.name
output planName string = plan.name
output planId string = plan.id
output planSku string = planSku
output retentionDays int = retentionDays
output flowRunTimeoutDays int = flowRunTimeoutDays
output maxWorkerLimit int = maxWorkers
output eventHubFullyQualifiedNamespace string = '${ehns.name}.servicebus.windows.net'
