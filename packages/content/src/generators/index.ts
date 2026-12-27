import type { QuestionGenerator } from '@ccna/shared'
import { stpCostGenerator, vlanTaggingLengthGenerator } from './access.ts'
import { binaryDecimalGenerator, osiLayerGenerator } from './addressing.ts'
import {
  automationRolesGenerator,
  jsonParseGenerator,
  restMethodGenerator,
} from './automation.ts'
import { ospfCostGenerator } from './ospf.ts'
import {
  etherchannelHashGenerator,
  etherchannelProtocolGenerator,
  macLearningGenerator,
} from './etherchannel.ts'
import { protocolPortGenerator, protocolTransportGenerator } from './protocol-port.ts'
import { privateRangeCountGenerator, privateRangeGenerator } from './private-range.ts'
import {
  aclEvaluationGenerator,
  portSecurityGenerator,
  vlanHoppingGenerator,
} from './security.ts'
import { dhcpDoraGenerator, patOverloadGenerator } from './services.ts'
import {
  flsmGenerator,
  longestPrefixMatchGenerator,
  subnetBroadcastGenerator,
  subnetHostCountGenerator,
  subnetMaskGenerator,
  subnetNetworkGenerator,
  subnetWildcardGenerator,
  summarizeGenerator,
} from './subnetting.ts'

export const generators: readonly QuestionGenerator[] = [
  binaryDecimalGenerator,
  osiLayerGenerator,
  protocolPortGenerator,
  protocolTransportGenerator,
  privateRangeGenerator,
  privateRangeCountGenerator,
  stpCostGenerator,
  vlanTaggingLengthGenerator,
  etherchannelProtocolGenerator,
  etherchannelHashGenerator,
  macLearningGenerator,
  subnetNetworkGenerator,
  subnetBroadcastGenerator,
  subnetHostCountGenerator,
  subnetMaskGenerator,
  subnetWildcardGenerator,
  flsmGenerator,
  summarizeGenerator,
  longestPrefixMatchGenerator,
  ospfCostGenerator,
  patOverloadGenerator,
  dhcpDoraGenerator,
  aclEvaluationGenerator,
  portSecurityGenerator,
  vlanHoppingGenerator,
  jsonParseGenerator,
  restMethodGenerator,
  automationRolesGenerator,
]
