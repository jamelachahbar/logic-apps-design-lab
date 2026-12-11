targetScope = 'resourceGroup'

@description('Existing Log Analytics workspace used by the base lab.')
param workspaceName string
@description('Existing Logic Apps Standard app deployed by the base lab.')
param logicAppName string
@description('Existing producer Event Hubs name; required for deployment validation.')
param producerEventHubName string = 'producer-out'
@description('Entra object ID of the operator who seeds synthetic rows.')
param operatorPrincipalId string
@allowed([ 'User', 'ServicePrincipal', 'Group' ])
param operatorPrincipalType string = 'User'
param location string = resourceGroup().location
@description('Short resource-name prefix.')
@maxLength(8)
param prefix string = 'lalab'

var suffix = uniqueString(resourceGroup().id)
var streamName = 'Custom-LabSecurityEvents_CL'
var logAnalyticsReaderRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '73c42c96-874c-492b-b04d-ab87d138a893')
var monitoringMetricsPublisherRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '3913510d-42f4-4e42-8a64-420c390055eb')

resource law 'Microsoft.OperationalInsights/workspaces@2022-10-01' existing = {
  name: workspaceName
}

resource la 'Microsoft.Web/sites@2023-01-01' existing = {
  name: logicAppName
}

resource labTable 'Microsoft.OperationalInsights/workspaces/tables@2022-10-01' = {
  parent: law
  name: 'LabSecurityEvents_CL'
  properties: {
    schema: {
      name: 'LabSecurityEvents_CL'
      columns: [
        { name: 'TimeGenerated', type: 'datetime' }
        { name: 'TestId', type: 'string' }
        { name: 'Seq', type: 'long' }
        { name: 'Source', type: 'string' }
        { name: 'DeviceName', type: 'string' }
        { name: 'ActionType', type: 'string' }
      ]
    }
  }
}

resource dce 'Microsoft.Insights/dataCollectionEndpoints@2023-03-11' = {
  name: '${prefix}-dce-${suffix}'
  location: location
  properties: {
    networkAcls: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

resource dcr 'Microsoft.Insights/dataCollectionRules@2022-06-01' = {
  name: '${prefix}-dcr-${suffix}'
  location: location
  kind: 'Direct'
  properties: {
    dataCollectionEndpointId: dce.id
    streamDeclarations: {
      'Custom-LabSecurityEvents_CL': {
        columns: [
          { name: 'Time', type: 'datetime' }
          { name: 'TestId', type: 'string' }
          { name: 'Seq', type: 'long' }
          { name: 'Source', type: 'string' }
          { name: 'DeviceName', type: 'string' }
          { name: 'ActionType', type: 'string' }
        ]
      }
    }
    destinations: {
      logAnalytics: [
        {
          workspaceResourceId: law.id
          name: 'labWorkspace'
        }
      ]
    }
    dataFlows: [
      {
        streams: [ 'Custom-LabSecurityEvents_CL' ]
        destinations: [ 'labWorkspace' ]
        transformKql: 'source | project TimeGenerated = Time, TestId, Seq, Source, DeviceName, ActionType'
        outputStream: 'Custom-LabSecurityEvents_CL'
      }
    ]
  }
  dependsOn: [ labTable ]
}

resource monitorLogsConnection 'Microsoft.Web/connections@2016-06-01' = {
  name: '${prefix}-monitorlogs-${suffix}'
  location: location
  kind: 'V2'
  properties: {
    displayName: 'Logic Apps design lab Azure Monitor Logs'
    api: {
      id: subscriptionResourceId('Microsoft.Web/locations/managedApis', location, 'azuremonitorlogs')
    }
    parameterValueSet: {
      name: 'managedIdentityAuth'
      values: {}
    }
  }
}

resource monitorLogsAccess 'Microsoft.Web/connections/accessPolicies@2016-06-01' = {
  parent: monitorLogsConnection
  name: guid(la.id, 'monitorlogs-access')
  location: location
  properties: {
    principal: {
      type: 'ActiveDirectory'
      identity: {
        objectId: la.identity.principalId
        tenantId: subscription().tenantId
      }
    }
  }
}

resource logicAppLogsReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(law.id, la.id, logAnalyticsReaderRoleId)
  scope: law
  properties: {
    roleDefinitionId: logAnalyticsReaderRoleId
    principalId: la.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

resource operatorIngest 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(dcr.id, operatorPrincipalId, monitoringMetricsPublisherRoleId)
  scope: dcr
  properties: {
    roleDefinitionId: monitoringMetricsPublisherRoleId
    principalId: operatorPrincipalId
    principalType: operatorPrincipalType
  }
}

output workspaceName string = law.name
output workspaceId string = law.properties.customerId
output workspaceResourceId string = law.id
output logicAppName string = la.name
output logicAppId string = la.id
output subscriptionId string = subscription().subscriptionId
output resourceGroup string = resourceGroup().name
output dataCollectionRuleId string = dcr.id
output dataCollectionRuleImmutableId string = dcr.properties.immutableId
output dataCollectionEndpoint string = dce.properties.logsIngestion.endpoint
output streamName string = streamName
output tableName string = labTable.name
output azureMonitorLogsApiId string = monitorLogsConnection.properties.api.id
output azureMonitorLogsConnectionId string = monitorLogsConnection.id
output producerEventHubName string = producerEventHubName
