---
title: "Amazon S3 in the browser"
description: "How to see where the space and the money go in S3 with aws-analyzer: a map of a bucket, the biggest and oldest files, copies, old versions, a lifecycle rule tried before you set it, and files that would break a job."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/s3.svg" alt="" width="32" height="32"> Amazon S3</p>

# See what a bucket costs, and clean it up { #s3-analytics }

*Analytics* adds up every file below the folder you're in, and says what takes the space, what it costs and what to do about it.
{ .lede }

![S3's Analytics of acme-warehouse, Space and cost: 5.0 TB in 446 files, about $62.27 a month, with buttons for the biggest files and for trying the rule; a strip of numbers, 1.6 TB in Standard unchanged for 90 days or more in amber; then a map of every folder two levels down, each tile shaded by how long ago its files changed, archive/ the largest](../images/browser-s3-analytics-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![S3's Analytics of acme-warehouse, Space and cost: 5.0 TB in 446 files, about $62.27 a month, with buttons for the biggest files and for trying the rule; a strip of numbers, 1.6 TB in Standard unchanged for 90 days or more in amber; then a map of every folder two levels down, each tile shaded by how long ago its files changed, archive/ the largest](../images/browser-s3-analytics-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A tile is a folder: point at it to see what's in it, click it to go inside. Colour the map by age, storage class or file type, and size it by bytes, cost or number of files. The path and Up stay in Analytics.
{ .muted }

## Find the big old files { #s3-files }

*Biggest and newest* puts every file in a box by its size and its age, so what's big and forgotten gathers in the top right.
{ .gist }

![Biggest and newest: 10 files hold half of the 5.0 TB; every file by size and age as a grid, the big and old boxes lit; under it the 63 largest files over 100 MB unchanged for 3 months, with their size, age and storage class](../images/browser-s3-analytics-files-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Biggest and newest: 10 files hold half of the 5.0 TB; every file by size and age as a grid, the big and old boxes lit; under it the 63 largest files over 100 MB unchanged for 3 months, with their size, age and storage class](../images/browser-s3-analytics-files-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

Click a box, or *Largest*, *Newest*, *Oldest* and *Big and old*, to list its files.
{ .muted }

## Clear copies { #s3-duplicates }

*Duplicates* finds files stored twice, shows which folder repeats which, and writes the script that deletes the copies you tick.
{ .gist }

![Duplicates: 237.4 GB is stored more than once; ribbons join orders/ to its copies in backup/, exports/ and scratch/; under them each file stored more than once with a box per copy, and a bar saying 2 copies ticked, 32.0 GB, $0.74 a month, with Write the script](../images/browser-s3-analytics-duplicates-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Duplicates: 237.4 GB is stored more than once; ribbons join orders/ to its copies in backup/, exports/ and scratch/; under them each file stored more than once with a box per copy, and a bar saying 2 copies ticked, 32.0 GB, $0.74 a month, with Write the script](../images/browser-s3-analytics-duplicates-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

It goes by S3's own checksums and reads no file. Two copies uploaded in different ways can have different checksums: *Read them to be sure* compares their contents, up to 10 GB. *Keep this one* changes which copy stays. The page never deletes anything: the script is for you to run, and it checks the kept file is still there first.
{ .muted }

## Clear old versions { #s3-versions }

*Old versions* shows what replaced and deleted files still cost, and what a rule would free.
{ .gist }

![Old versions: 550.6 GB, 10% of what's stored, mostly files somebody already deleted; a sentence to edit, delete old versions 30 days after they're replaced but always keep the newest 3, frees 68.2 GB; then each file's versions as dots through time, with a line to drag](../images/browser-s3-analytics-versions-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Old versions: 550.6 GB, 10% of what's stored, mostly files somebody already deleted; a sentence to edit, delete old versions 30 days after they're replaced but always keep the newest 3, frees 68.2 GB; then each file's versions as dots through time, with a line to drag](../images/browser-s3-analytics-versions-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

Drag the line, or type the days and how many to keep: the dots that would go turn hollow, and the command under them follows.
{ .muted }

## Try a lifecycle rule { #s3-rule }

*Try a rule* says what moving or deleting old files would save, as you change it.
{ .gist }

![Try a rule: move files to Glacier Instant once they're 30 days old saves $33.74 a month; bars of the files by age, the ones that move in green right of a handle to drag; every other storage class with what it would save, what it costs once and how fast files read back; and the year ahead, $404.89 saved](../images/browser-s3-analytics-rule-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Try a rule: move files to Glacier Instant once they're 30 days old saves $33.74 a month; bars of the files by age, the ones that move in green right of a handle to drag; every other storage class with what it would save, what it costs once and how fast files read back; and the year ahead, $404.89 saved](../images/browser-s3-analytics-rule-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

It opens on the rule that saves the most. The copied command keeps the bucket's other rules, since S3 replaces them all at once.
{ .muted }

## Check a backup { #s3-compare }

*Compare* puts two folders side by side, says which files are missing or changed, and gives the command that brings them in line.
{ .gist }

![Compare: 7 files differ between orders and backup/orders; a bar on each side per subfolder, the same, changed or only on this side; under it the files that aren't the same, each with its size and age on both sides](../images/browser-s3-analytics-compare-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![Compare: 7 files differ between orders and backup/orders; a bar on each side per subfolder, the same, changed or only on this side; under it the files that aren't the same, each with its size and age on both sides](../images/browser-s3-analytics-compare-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

It suggests folders to compare with: a backup beside this one, or the same path in another bucket. The `aws s3 sync` commands come with `--dryrun`, and say when they'd write over a newer file.
{ .muted }

## Check files before a job reads them { #s3-inside }

*Inside the files* looks into the first 200 and finds the ones that would trip up a job: broken, empty, not what their name says, a scanned PDF, other columns than the rest.
{ .gist }

![Inside the files of samples/: 6 files would trip up a job that reads this folder; a square per file by kind, coloured by what's wrong, the one picked described beside them; under it the columns that don't line up, a line per set of columns](../images/browser-s3-analytics-inside-light.webp#only-light){ width="1280" height="1080" loading=lazy }
![Inside the files of samples/: 6 files would trip up a job that reads this folder; a square per file by kind, coloured by what's wrong, the one picked described beside them; under it the columns that don't line up, a line per set of columns](../images/browser-s3-analytics-inside-dark.webp#only-dark){ width="1280" height="1080" loading=lazy }

It reads parts of files, so it waits for a click. Click a square for what's in that file.
{ .muted }

With no bucket open, Analytics is a map of every bucket and [what needs attention](around.md#attention) in them.

??? more "What it reads, and what it costs"
    Every tab but *Inside the files* reads names, sizes, dates and checksums (`s3:ListBucket`; `s3:ListBucketVersions` for old versions; `s3:GetLifecycleConfiguration` for the rules there already), never a file's contents: a thousand names a request, about $0.005 per thousand requests. Each stops at a limit and says so; *Read every file* goes on, and *Stop* keeps what it had counted. The map of every bucket uses CloudWatch's daily sizes. A result stays until you press *Read again* or reload the page. Prices are list prices for storage only.
