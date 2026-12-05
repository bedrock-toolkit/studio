(module
  ;; One page for the result, one for the next channel. Each holds 16,384 float32 samples.
  (memory (export "memory") 2 2)
  (func (export "addChannel") (param $count i32) (param $weight f32)
    (local $i i32)
    (local $addr i32)
    (block $done
      (loop $sample
        (br_if $done (i32.ge_u (local.get $i) (local.get $count)))
        (local.set $addr (i32.shl (local.get $i) (i32.const 2)))
        (f32.store (local.get $addr)
          (f32.add (f32.load (local.get $addr))
            (f32.mul (f32.load offset=65536 (local.get $addr)) (local.get $weight))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $sample)))))
