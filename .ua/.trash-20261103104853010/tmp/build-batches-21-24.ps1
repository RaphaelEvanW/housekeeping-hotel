$ErrorActionPreference='Stop'
$u='.ua'
$batchData=Get-Content "$u\intermediate\batches.json" -Raw | ConvertFrom-Json
$special=@{
'.env.example'=@{summary='Local-only example environment variables for development and test PostgreSQL credentials, connection URLs, optional photo storage, and development-user passwords.';tags=@('configuration','environment','local-development','database')}
'AGENTS.md'=@{summary='Repository guidance for coding agents, including project boundaries, workflow, domain invariants, security, testing, and communication rules.';tags=@('documentation','development','project-rules','agent-guidance')}
'PRODUCT.md'=@{summary='Durable product context describing Housekeeping users, purpose, workflows, language, and design constraints; PROJECT.md remains the authoritative business specification.';tags=@('documentation','product-specification','housekeeping','ux')}
'PROJECT.md'=@{summary='Authoritative business specification for the standalone Housekeeping application, covering domain rules, roles, workflows, technical direction, delivery milestones, and acceptance criteria.';tags=@('documentation','business-rules','product-specification','source-of-truth')}
'README.md'=@{summary='Project overview and local setup guide for running the Next.js application with PostgreSQL development and test containers, followed by validation and test commands.';tags=@('documentation','entry-point','setup','nextjs')}
'compose.yaml'=@{summary='Docker Compose configuration for separate PostgreSQL 17 development and disposable test databases, bound to loopback with health checks.';tags=@('containerization','local-development','database','testing')}
'package.json'=@{summary='NPM manifest defining the Next.js application scripts and runtime/development dependencies, including Prisma, Better Auth, Tailwind CSS, and Vitest.';tags=@('configuration','dependencies','build-system','scripts')}
'skills-lock.json'=@{summary='Lock metadata for the repository-installed agent skills used during project work.';tags=@('configuration','skills','development','tooling')}
'tsconfig.json'=@{summary='TypeScript compiler configuration for the application, including path aliases and source inclusion/exclusion rules.';tags=@('configuration','typescript','compiler','build-system')}
}
$prefixes=@{file='file:';config='config:';document='document:';service='service:';pipeline='pipeline:';resource='resource:';table='table:';schema='schema:';endpoint='endpoint:'}
foreach($i in 21..24){
  $batch=$batchData.batches|Where-Object batchIndex -eq $i
  $extract=Get-Content "$u\tmp\ua-file-extract-results-$i.json" -Raw|ConvertFrom-Json
  $nodes=@(); $edges=@()
  foreach($file in $batch.files){
    $path=$file.path; $parsed=$extract.results|Where-Object path -eq $path
    switch($file.fileCategory){
      'code' {$type='file'} 'config' {$type='config'} 'docs' {$type='document'}
      'data' {$ext=[IO.Path]::GetExtension($path); if($ext -eq '.sql'){$type='table'}elseif($ext -in @('.graphql','.gql','.proto','.prisma')){$type='schema'}else{$type='config'}}
      'infra' {$type='service'} 'markup' {$type='file'} 'script' {$type='file'} default {$type='file'}
    }
    $id=$prefixes[$type]+$path; $name=[IO.Path]::GetFileName($path); $lineCount=[int]$parsed.nonEmptyLines
    if($lineCount -lt 50){$complexity='simple'}elseif($lineCount -le 200){$complexity='moderate'}else{$complexity='complex'}
    if($i -in 21,22){
      $title=(Select-String -LiteralPath $path -Pattern '^## ' | Select-Object -First 1).Line.TrimStart('# ')
      $topic=($path.Split('/')[-1] -replace '\.md$','' -replace '[^a-zA-Z0-9]+','-').ToLower()
      $summary="Vercel React guidance for $title, with incorrect and corrected examples plus implementation notes for frontend rendering and performance."
      $tags=@('documentation','react','performance',$topic)
    }elseif($special.ContainsKey($path)){$summary=$special[$path].summary;$tags=$special[$path].tags}
    elseif($path -like '.impeccable/mocks/*.json'){$comp=$name -replace 'inventory-','' -replace '\.json$','';$summary="Unapproved synthetic design-comp input for the Housekeeping inventory screen, with composition $comp, design prompt, and example data.";$tags=@('design-mock','configuration','synthetic-data','inventory-ui')}
    elseif($path -like '.impeccable/mocks/*.prompt.txt'){$comp=$name -replace 'inventory-','' -replace '\.prompt\.txt$','';$summary="Design brief for inventory-$comp, specifying an Indonesian internal inventory interface, sample labels and statuses, and a distinct desktop layout composition.";$tags=@('documentation','design-brief','inventory-ui','synthetic-data')}
    else{$summary="Project file $path.";$tags=@('documentation','project-file','housekeeping')}
    $nodes+=,[ordered]@{id=$id;type=$type;name=$name;filePath=$path;summary=$summary;tags=$tags;complexity=$complexity}
  }
  if($i -eq 23){
    $edges+=,[ordered]@{source='config:.env.example';target='service:compose.yaml';type='configures';direction='forward';weight=0.6}
    $edges+=,[ordered]@{source='document:README.md';target='config:package.json';type='documents';direction='forward';weight=0.5}
    $edges+=,[ordered]@{source='document:AGENTS.md';target='document:PROJECT.md';type='documents';direction='forward';weight=0.5}
    $edges+=,[ordered]@{source='document:PRODUCT.md';target='document:PROJECT.md';type='documents';direction='forward';weight=0.5}
    $edges+=,[ordered]@{source='config:package.json';target='file:src/app/page.tsx';type='configures';direction='forward';weight=0.6}
    $edges+=,[ordered]@{source='config:tsconfig.json';target='file:src/app/page.tsx';type='configures';direction='forward';weight=0.6}
  }elseif($i -eq 24){foreach($letter in @('a','b','c')){$edges+=,[ordered]@{source="document:.impeccable/mocks/inventory-$letter.prompt.txt";target="config:.impeccable/mocks/inventory-$letter.json";type='documents';direction='forward';weight=0.5}}}
  $importCount=0; foreach($f in $batch.files){$importCount+=@($batch.batchImportData[$f.path]).Count}
  if($importCount -ne @($edges|Where-Object type -eq 'imports').Count){throw "Batch $i import edge mismatch: expected $importCount"}
  if($nodes.Count -gt 60 -or $edges.Count -gt 120){throw "Batch $i requires partitioning; nodes=$($nodes.Count), edges=$($edges.Count)"}
  $output=[ordered]@{nodes=$nodes;edges=$edges}; $json=ConvertTo-Json -InputObject $output -Depth 20
  [IO.File]::WriteAllText((Join-Path "$u\intermediate" "batch-$i.json"),$json,[Text.UTF8Encoding]::new($false))
  $check=Get-Content (Join-Path "$u\intermediate" "batch-$i.json") -Raw|ConvertFrom-Json
  $duplicates=@($check.nodes|Group-Object id|Where-Object Count -gt 1)
  if($duplicates.Count){throw "Duplicate nodes in batch $i"}
  Write-Output "Batch ${i}: $($check.nodes.Count) nodes, $($check.edges.Count) edges, import edges $importCount"
}
