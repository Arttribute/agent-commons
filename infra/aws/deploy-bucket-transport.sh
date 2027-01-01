#!/usr/bin/env bash
# Apply a dedicated deny policy without rewriting the API bootstrap stack.
set -euo pipefail
export AWS_PAGER=""
dir="$(cd "$(dirname "$0")" && pwd)"
purpose=${1:?Select files-staging, files or cicd}
case "$purpose" in
  files-staging) source=agent-commons-api-bootstrap-staging; resource=AgentFilesBucket ;;
  files) source=agent-commons-api-bootstrap; resource=AgentFilesBucket ;;
  cicd) source=agent-commons-api-bootstrap; resource=SourceBucket ;;
  *) exit 2 ;;
esac
stack="agent-commons-https-$purpose"
template="$dir/secure-bucket-transport.yml"
aws cloudformation validate-template --template-body "file://$template" >/dev/null
bucket=$(aws cloudformation describe-stack-resource --stack-name "$source" --logical-resource-id "$resource" \
  --query StackResourceDetail.PhysicalResourceId --output text)
account=$(aws sts get-caller-identity --query Account --output text)
region=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region)}}
[[ "$bucket" == "agent-commons-$purpose-$account-$region" ]] || exit 2
# Never replace a bucket policy maintained by another stack or operator.
if policy=$(aws s3api get-bucket-policy --bucket "$bucket" --query Policy --output text 2>&1); then
  managed=$(aws cloudformation describe-stack-resource --stack-name "$stack" \
    --logical-resource-id RequireSecureTransport --query StackResourceDetail.ResourceType --output text)
  [[ "$managed" == AWS::S3::BucketPolicy ]]
  jq -e '.Statement | length==1 and .[0].Sid=="DenyInsecureTransport" and .[0].Effect=="Deny"' \
    <<<"$policy" >/dev/null || { echo 'Unexpected policy. Review separately.' >&2; exit 1; }
elif [[ "$policy" != *NoSuchBucketPolicy* ]]; then
  echo 'Could not verify the existing bucket policy' >&2
  exit 1
fi
if [[ "${2:-}" != --apply ]]; then
  echo "Validated $stack. Pass --apply to deploy."
  exit 0
fi
aws cloudformation deploy --stack-name "$stack" --template-file "$template" \
  --parameter-overrides "Purpose=$purpose" --tags Application=AgentCommons --no-fail-on-empty-changeset
aws s3api head-bucket --bucket "$bucket" >/dev/null
aws s3api get-bucket-policy --bucket "$bucket" --query Policy --output text | \
  jq -e 'any(.Statement[]; .Effect=="Deny" and .Condition.Bool["aws:SecureTransport"]=="false")' >/dev/null
echo "$purpose secure transport confirmed"
