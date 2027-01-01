#!/usr/bin/env bash
# AWS read-only control check. No object listing, reads, or downloads.
set -euo pipefail
export AWS_PAGER=""
outcome=0
for stack in agent-commons-api-bootstrap-staging agent-commons-api-bootstrap; do
  resources=(AgentFilesBucket)
  if [[ "$stack" == agent-commons-api-bootstrap ]]; then resources+=(SourceBucket); fi
  for resource in "${resources[@]}"; do
    bucket=$(aws cloudformation describe-stack-resource --stack-name "$stack" --logical-resource-id "$resource" \
      --query StackResourceDetail.PhysicalResourceId --output text)
    public=$(aws s3api get-public-access-block --bucket "$bucket" --query PublicAccessBlockConfiguration --output json)
    encryption=$(aws s3api get-bucket-encryption --bucket "$bucket" --query ServerSideEncryptionConfiguration --output json)
    versioning=$(aws s3api get-bucket-versioning --bucket "$bucket" --query Status --output text)
    if [[ "$versioning" == Enabled ]] && \
       jq -e 'length==4 and all(.[]; .==true)' <<<"$public" >/dev/null && \
       jq -e 'any(.Rules[]; .ApplyServerSideEncryptionByDefault.SSEAlgorithm|IN("AES256","aws:kms","aws:kms:dsse"))' <<<"$encryption" >/dev/null; then
      echo "OK      $stack $resource private, encrypted and versioned"
    else
      echo "REVIEW  $stack $resource privacy, encryption or versioning"
      outcome=1
    fi
    if aws s3api get-bucket-policy --bucket "$bucket" --query Policy --output text 2>/dev/null | \
       jq -e --arg arn "arn:aws:s3:::$bucket" 'any(.Statement[]; .Effect=="Deny" and .Principal=="*" and .Action=="s3:*" and
       (.Resource|index($arn)!=null and index($arn+"/*")!=null) and .Condition.Bool["aws:SecureTransport"]=="false")' >/dev/null; then
      echo "OK      $stack $resource enforces HTTPS"
    else
      echo "REVIEW  $stack $resource HTTPS policy missing or unavailable"
      outcome=1
    fi
  done
done
if aws ecr describe-repositories --repository-names agent-commons/commons-api agent-commons/identity agent-commons/api-gateway \
   --query repositories --output json | jq -e 'length==3 and all(.[]; .imageTagMutability=="IMMUTABLE" and .imageScanningConfiguration.scanOnPush)' >/dev/null; then
  echo 'OK      Application image tags immutable with scanning enabled'
else
  echo 'REVIEW  Application image immutability or scanning'
  outcome=1
fi
exit "$outcome"
