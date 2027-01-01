#!/usr/bin/env bash
# Read control metadata only. Keep output in a restricted evidence store.
set -euo pipefail
export AWS_PAGER=""
for tool in gh aws jq supabase; do command -v "$tool" >/dev/null || exit 2; done
failed=0
check() {
  if jq -e "$2" >/dev/null 2>&1 <<<"$3"; then
    echo "OK      $1"
  else
    echo "REVIEW  $1"
    failed=1
  fi
}
echo "Agent Commons control check $(date -u +%FT%TZ)"
repo=repos/Arttribute/agent-commons
check 'GitHub secret scanning and push protection' \
  '.secret_scanning.status=="enabled" and .secret_scanning_push_protection.status=="enabled"' \
  "$(gh api "$repo" --jq .security_and_analysis)"
for branch in main staging; do
  rules=$(gh api "$repo/rules/branches/$branch")
  check "$branch deletion and force-push protections" \
    'any(.[]; .type=="deletion") and any(.[]; .type=="non_fast_forward")' "$rules"
  if [[ "$branch" == main ]]; then
    check 'Production requires the promotion PR and GitHub Actions check' \
      'any(.[]; .type=="pull_request" and .parameters.allowed_merge_methods==["merge"]) and
       any(.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[];
           .context=="Main only accepts staging" and .integration_id==15368)' "$rules"
  fi
done

check 'AWS root MFA and zero root access keys' \
  '.AccountMFAEnabled==1 and .AccountAccessKeysPresent==0' \
  "$(aws iam get-account-summary --query SummaryMap --output json)"
check 'Image scanning for deployed repositories' \
  'length==3 and all(.[]; .imageScanningConfiguration.scanOnPush)' \
  "$(aws ecr describe-repositories --repository-names agent-commons/commons-api agent-commons/identity agent-commons/api-gateway --query repositories --output json)"
topic=$(aws cloudwatch describe-alarms --alarm-names agent-commons-api-prod-build-failures --query 'MetricAlarms[0].AlarmActions[0]' --output text)
[[ "$topic" == arn:aws:sns:*:*:agent-commons-prod-alerts ]] || exit 2
check 'Production notification topic has a confirmed subscription' \
  '(.SubscriptionsConfirmed|tonumber)>0' \
  "$(aws sns get-topic-attributes --topic-arn "$topic" --query Attributes --output json)"
for service in agent-commons-api-staging agent-commons-api-production commons-identity-production commons-api-gateway-production; do
  definition=$(aws ecs describe-services --cluster default --services "$service" \
    --query 'services[0].deployments[?status==`PRIMARY`].taskDefinition | [0]' --output text)
  group=$(aws ecs describe-task-definition --task-definition "$definition" \
    --query 'taskDefinition.containerDefinitions[0].logConfiguration.options."awslogs-group"' --output text)
  [[ "$group" == /aws/ecs/default/"$service"-* ]] || exit 2
  filters=$(aws logs describe-metric-filters --log-group-name "$group" --query metricFilters --output json)
  check "$service security metrics on active logs" \
    "[.[].metricTransformations[] | select(.metricNamespace==\"AgentCommons/Security\") | .metricName] | contains([\"$service-denied\",\"$service-failures\"])" "$filters"
  alarms=$(aws cloudwatch describe-alarms --alarm-names "$service-sustained-denials" "$service-sustained-failures" --query MetricAlarms --output json)
  check "$service alarms configured and healthy" \
    'length==2 and all(.[]; .Namespace=="AgentCommons/Security" and .StateValue=="OK" and .ActionsEnabled)' "$alarms"
  if [[ "$service" == *-production ]]; then
    check "$service alarms route to production topic" "length==2 and all(.[]; .AlarmActions|index(\"$topic\")!=null)" "$alarms"
  fi
done

projects=$(supabase projects list --output json)
for name in "Agent Commons" "Agent Commons Production"; do
  ref=$(jq -er --arg name "$name" '[.[]|select(.name==$name)]|select(length==1)|.[0].id' <<<"$projects")
  backups=$(supabase backups list --project-ref "$ref" --output json)
  check "$name has a completed backup within 36 hours" \
    'any(.backups[]; .status=="COMPLETED" and ((.inserted_at|sub("\\.[0-9]+Z$";"Z")|fromdateiso8601) as $t | $t<=now and $t>now-129600))' "$backups"
  config=$(supabase ssl-enforcement get --experimental --project-ref "$ref" --output json)
  check "$name database enforces TLS for every client" '.currentConfig.database==true' "$config"
done
exit "$failed"
