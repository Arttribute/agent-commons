#!/usr/bin/env bash
# Use the active task definition. ECS Express can retain old log groups.
set -euo pipefail
export AWS_PAGER=""
root="$(cd "$(dirname "$0")" && pwd)"
service=${1:?Pass the ECS service name}
template="$root/security-events.yml"
aws cloudformation validate-template --template-body "file://$template" >/dev/null
case "$service" in
  agent-commons-api-staging) topic="" ;;
  agent-commons-api-production|commons-identity-production|commons-api-gateway-production)
    topic="$(aws cloudwatch describe-alarms --alarm-names agent-commons-api-prod-build-failures \
      --query 'MetricAlarms[0].AlarmActions[0]' --output text)"
    [[ "$topic" == arn:aws:sns:*:*:agent-commons-prod-alerts ]] || exit 1
    ;;
  *) echo 'Unsupported service' >&2; exit 1 ;;
esac
definition="$(aws ecs describe-services --cluster default --services "$service" \
  --query 'services[0].deployments[?status==`PRIMARY`].taskDefinition | [0]' --output text)"
group="$(aws ecs describe-task-definition --task-definition "$definition" \
  --query 'taskDefinition.containerDefinitions[0].logConfiguration.options."awslogs-group"' --output text)"
[[ "$group" == /aws/ecs/default/"$service"-* ]] || { echo 'Unexpected log group' >&2; exit 1; }
stack="$service-security-events"
if [[ "${2:-}" != --apply ]]; then
  echo "Validated $stack. Pass --apply to deploy."
  exit 0
fi
aws cloudformation deploy --stack-name "$stack" --template-file "$template" \
  --parameter-overrides "Service=$service" "LogGroup=$group" "AlarmTopicArn=$topic" \
  --tags Application=AgentCommons --no-fail-on-empty-changeset
aws cloudwatch describe-alarms --alarm-names "$service-sustained-denials" "$service-sustained-failures" \
  --query 'MetricAlarms[].[AlarmName,StateValue]' --output table
