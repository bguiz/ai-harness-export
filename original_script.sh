#!/bin/bash

# note originally a gist: https://gist.github.com/bguiz/28c5ecbed0fa051d2878e89db41f4aea
# and posted about here: https://linkedin.com/posts/brendangraetz_heres-a-fast-way-to-export-an-entire-activity-7515642475370201089-NL6D

# cd into your project's root dir

claude_raw_chats_dir=~/.claude/projects/"${PWD//\//-}"
ls -lat ${claude_raw_chats_dir}/*.jsonl

# pick one of those files
target_chat=
# example:
# target_chat=/path/to/projects/dce7c3b8-034a-42c5-866c-25b810bb4181.jsonl

# use jq to filter out tool calls (and anything else that isn't your prompts or Ai responses)
# write to file ./tmp/claude_chat_(…timestamp).txt
mkdir -p ${PWD}/tmp/
output_filename=${PWD}/tmp/claude_chat_$(date +"%Y%m%d-%H%M").txt
jq -r '                                    
  select(.type=="user" or .type=="assistant") | 
  "[" + .type + "]\n" +
  (.message.content // .content | if type=="string" then . else .[]? | select(.type=="text") | .text end) +
  "\n"
' ${target_chat} > ${output_filename}

# use this file similar to a handoff in another chat
echo "${output_filename}"
