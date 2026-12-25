use std::{env, fs, thread, time::Instant};
const GROUPS: usize = 64;
type Row = [u32; 4];
type Partial = ([u64; GROUPS], [u64; GROUPS], f64);
#[derive(Clone, Copy)]
struct Query { days: u32, region: i32, by_region: bool, rounds: usize }

fn kernel(rows: &[Row], q: Query) -> Partial {
    let t = Instant::now();
    let mut counts = [0u64; GROUPS];
    let mut sums = [0u64; GROUPS];
    for &[day, r, c, value] in rows {
        if day >= q.days || (q.region != -1 && r != q.region as u32) { continue; }
        let key = (if q.by_region { r*8+c } else { c*8+r }) as usize;
        let mut x = value;
        for _ in 0..q.rounds {
            x = (x * 33 + day + c) & 0xFFFFFF;
        }
        counts[key] += 1;
        sums[key] += u64::from(x);
    }
    (counts, sums, t.elapsed().as_secs_f64())
}
fn main() {
    let args: Vec<String> = env::args().collect();
    assert_eq!(args.len(), 8, "path mode workers days region grouping rounds");
    let started = Instant::now();
    let t = Instant::now();
    let raw = fs::read(&args[1]).expect("dataset");
    let read = t.elapsed().as_secs_f64();
    assert!(!raw.is_empty() && raw.len()%16==0);
    let t = Instant::now();
    let rows: Vec<Row> = raw.chunks_exact(16).map(|chunk| {
        std::array::from_fn(|i| u32::from_le_bytes(chunk[i*4..i*4+4].try_into().unwrap()))
    }).collect();
    let convert = t.elapsed().as_secs_f64();
    let n = rows.len();
    let workers = if args[2]=="sequential" {1} else {args[3].parse::<usize>().unwrap().min(n)};
    let q = Query{days:args[4].parse().unwrap(), region:args[5].parse().unwrap(), by_region:args[6]=="region", rounds:args[7].parse().unwrap()};
    let t=Instant::now();
    let bounds: Vec<(usize,usize)> = (0..workers).map(|i|(i*n/workers,(i+1)*n/workers)).collect();
    let prepare=t.elapsed().as_secs_f64();
    let t=Instant::now();
    let partial: Vec<Partial> = if workers==1 {vec![kernel(&rows,q)]} else {
        thread::scope(|scope| {
            let handles: Vec<_> = bounds.iter().map(|&(a,b)| {
                let slice=&rows[a..b];
                scope.spawn(move || kernel(slice,q))
            }).collect();
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        })
    };
    let execute=t.elapsed().as_secs_f64();
    let t=Instant::now();
    let mut counts=[0u64;GROUPS]; let mut sums=[0u64;GROUPS];
    for (c,s,_) in &partial { for i in 0..GROUPS { counts[i]+=c[i]; sums[i]+=s[i]; } }
    let merge=t.elapsed().as_secs_f64();
    let wall: Vec<f64> = partial.iter().map(|p|p.2).collect();
    let t=Instant::now(); drop(rows); drop(raw);
    let cleanup=t.elapsed().as_secs_f64();
    let total=started.elapsed().as_secs_f64();
    println!("{{\"rows\":{n},\"workers\":{workers},\"runtime\":\"Rust release\",\"gil_enabled\":null,\"phases\":{{\"read\":{read},\"convert\":{convert},\"prepare\":{prepare},\"execute\":{execute},\"shutdown\":0,\"merge\":{merge},\"cleanup\":{cleanup}}},\"total\":{total},\"worker_wall\":{wall:?},\"worker_cpu\":null,\"parent_gc_seconds\":null,\"parent_gc_events\":null,\"parent_peak_rss_bytes\":null,\"counts\":{counts:?},\"sums\":{sums:?}}}");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn known_query() {
        let rows=[[2,1,3,1000],[9,1,3,2000],[3,2,0,3000]];
        let (c,s,_)=kernel(&rows,Query{days:5,region:1,by_region:true,rounds:1});
        assert_eq!(c[11],1); assert_eq!(s[11],33005);
    }
}
